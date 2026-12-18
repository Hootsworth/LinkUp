// LAN discovery never advertises the pairing code. Only answer while hosting.
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    net::{IpAddr, Ipv4Addr},
    sync::{
        atomic::{AtomicU32, Ordering},
        LazyLock, Mutex,
    },
    time::{Duration, Instant},
};
use tauri::Emitter;
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::{TcpListener, TcpStream, UdpSocket},
    sync::oneshot,
    time::timeout,
};

fn local(ip: IpAddr) -> bool {
    matches!(ip, IpAddr::V4(v) if v.is_private() || v.is_loopback() || v.is_link_local())
}

const QUERY: &[u8] = b"linkup/discover/1";
const REPLY: &[u8] = b"linkup/host/1";
const LIMIT: usize = 65536;
static NEXT: AtomicU32 = AtomicU32::new(1);
static PENDING: LazyLock<Mutex<HashMap<u32, oneshot::Sender<Value>>>> =
    LazyLock::new(Default::default);
static STOP: Mutex<Option<oneshot::Sender<()>>> = Mutex::new(None);

#[tauri::command]
pub async fn discover_hosts() -> Result<Vec<String>, String> {
    let socket = UdpSocket::bind("0.0.0.0:0")
        .await
        .map_err(|e| e.to_string())?;
    socket.set_broadcast(true).map_err(|e| e.to_string())?;
    socket
        .send_to(QUERY, "255.255.255.255:8081")
        .await
        .map_err(|e| e.to_string())?;
    let mut found = Vec::new();
    let mut buf = [0; 64];
    let _ = timeout(Duration::from_millis(900), async {
        while let Ok((n, addr)) = socket.recv_from(&mut buf).await {
            let ip = addr.ip().to_string();
            if local(addr.ip()) && addr.port() == 8081 && &buf[..n] == REPLY && !found.contains(&ip)
            {
                found.push(ip);
                if found.len() == 32 {
                    break;
                }
            }
        }
    })
    .await;
    Ok(found)
}

#[tauri::command]
pub async fn pair_lan(ip: String, offer: Value) -> Result<Value, String> {
    let ip = ip
        .parse::<Ipv4Addr>()
        .map_err(|_| "Enter an IPv4 address")?;
    if !local(ip.into()) {
        return Err("Use WSS outside your LAN".into());
    }
    let body = offer.to_string();
    if body.len() > LIMIT {
        return Err("Offer too large".into());
    }
    let wait = if offer["restart"] == true { 7 } else { 50 };
    timeout(Duration::from_secs(wait), async {
        let mut stream = TcpStream::connect((ip, 8081)).await?;
        let headers = format!(
            "POST /pair HTTP/1.1\r\nHost: {ip}:8081\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len()
        );
        stream.write_all(format!("{headers}{body}").as_bytes()).await?;
        let mut response = String::new();
        stream.take((LIMIT + 1024) as u64).read_to_string(&mut response).await?;
        let (_, body) = response.split_once("\r\n\r\n").ok_or(std::io::ErrorKind::InvalidData)?;
        Ok::<Value, std::io::Error>(serde_json::from_str(body)?)
    })
    .await
    .map_err(|_| "LAN pairing timed out")?
    .map_err(|e| e.to_string())
}

async fn read_offer(stream: &mut TcpStream) -> Option<Value> {
    let mut buf = Vec::new();
    let mut chunk = [0; 2048];
    let end = loop {
        let n = stream.read(&mut chunk).await.ok()?;
        if n == 0 {
            return None;
        }
        buf.extend_from_slice(&chunk[..n]);
        if let Some(i) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
            break i + 4;
        }
        if buf.len() > 4096 {
            return None;
        }
    };
    let headers = std::str::from_utf8(&buf[..end]).ok()?;
    if !headers.starts_with("POST /pair HTTP/1.1\r\n")
        || headers.to_ascii_lowercase().contains("\r\norigin:")
    {
        return None;
    }
    let len = headers.lines().find_map(|line| {
        let (k, v) = line.split_once(':')?;
        if k.eq_ignore_ascii_case("content-length") {
            v.trim().parse::<usize>().ok()
        } else {
            None
        }
    })?;
    if len > LIMIT || buf.len() > end + len {
        return None;
    }
    let start = buf.len();
    buf.resize(end + len, 0);
    stream.read_exact(&mut buf[start..]).await.ok()?;
    serde_json::from_slice(&buf[end..]).ok()
}

#[tauri::command]
pub fn answer_lan(id: u32, answer: Value) {
    if let Some(tx) = PENDING.lock().unwrap().remove(&id) {
        let _ = tx.send(answer);
    }
}

pub fn stop() {
    if let Some(tx) = STOP.lock().unwrap().take() {
        let _ = tx.send(());
    }
    PENDING.lock().unwrap().clear();
}

#[tauri::command]
pub async fn start_lan(app: tauri::AppHandle, code: String) -> Result<bool, String> {
    stop();
    let tcp = TcpListener::bind("0.0.0.0:8081")
        .await
        .map_err(|e| e.to_string())?;
    let udp = UdpSocket::bind("0.0.0.0:8081").await.ok();
    let discovery = udp.is_some();
    let (tx, mut rx) = oneshot::channel();
    *STOP.lock().unwrap() = Some(tx);
    tauri::async_runtime::spawn(async move {
        let mut tasks = tokio::task::JoinSet::new();
        if let Some(socket) = udp {
            tasks.spawn(async move {
                let mut buf = [0; 64];
                while let Ok((n, addr)) = socket.recv_from(&mut buf).await {
                    if local(addr.ip()) && &buf[..n] == QUERY {
                        let _ = socket.send_to(REPLY, addr).await;
                    }
                }
            });
        }
        let mut attempts = HashMap::new();
        let mut window = Instant::now();
        loop {
            let (stream, addr) = tokio::select! {
                _ = &mut rx => break,
                Some(_) = tasks.join_next(), if !tasks.is_empty() => continue,
                res = tcp.accept() => match res {
                    Ok(connection) => connection,
                    Err(_) => break,
                }
            };
            if window.elapsed() >= Duration::from_secs(60) {
                attempts.clear();
                window = Instant::now();
            }
            if !local(addr.ip()) || tasks.len() >= 16 || attempts.len() >= 512 {
                continue;
            }
            let count = attempts.entry(addr.ip()).or_insert(0);
            if *count >= 12 {
                continue;
            }
            *count += 1;
            tasks.spawn(handle_offer(stream, addr.ip(), app.clone(), code.clone()));
        }
    });
    Ok(discovery)
}

async fn handle_offer(mut stream: TcpStream, ip: IpAddr, app: tauri::AppHandle, code: String) {
    let Ok(Some(offer)) = timeout(Duration::from_secs(4), read_offer(&mut stream)).await else {
        return;
    };
    let mut answer = json!({"rejected": true});
    if offer["code"] == code && offer["sdp"]["type"] == "offer" {
        let id = NEXT.fetch_add(1, Ordering::Relaxed);
        let (tx, rx) = oneshot::channel();
        PENDING.lock().unwrap().insert(id, tx);
        if app
            .emit("lan-offer", json!({"id":id, "offer":offer, "ip":ip}))
            .is_ok()
        {
            if let Ok(Ok(value)) = timeout(Duration::from_secs(44), rx).await {
                answer = value;
            }
        }
        PENDING.lock().unwrap().remove(&id);
    }
    let body = answer.to_string();
    let headers=format!("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len());
    let _ = stream
        .write_all(format!("{headers}{body}").as_bytes())
        .await;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn fragmented_offer_and_bounded_body() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let send = tokio::spawn(async move {
            let mut stream = TcpStream::connect(addr).await.unwrap();
            let body = json!({"sdp": "x".repeat(24000)}).to_string();
            stream
                .write_all(
                    format!(
                        "POST /pair HTTP/1.1\r\nContent-Length: {}\r\n\r\n",
                        body.len()
                    )
                    .as_bytes(),
                )
                .await
                .unwrap();
            for chunk in body.as_bytes().chunks(311) {
                stream.write_all(chunk).await.unwrap();
            }
        });
        let (mut peer, _) = listener.accept().await.unwrap();
        assert_eq!(
            read_offer(&mut peer).await.unwrap()["sdp"],
            "x".repeat(24000)
        );
        send.await.unwrap();
        for headers in [
            "Content-Length: 65537",
            "Origin: https://example.org\r\nContent-Length: 2",
        ] {
            let mut stream = TcpStream::connect(addr).await.unwrap();
            stream
                .write_all(format!("POST /pair HTTP/1.1\r\n{headers}\r\n\r\n{{}}").as_bytes())
                .await
                .unwrap();
            stream.shutdown().await.unwrap();
            let (mut peer, _) = listener.accept().await.unwrap();
            assert!(read_offer(&mut peer).await.is_none());
        }
    }

    #[tokio::test]
    async fn reject_non_lan_destinations() {
        for ip in ["8.8.8.8", "example.org", "127.0.0.1:443"] {
            assert!(pair_lan(ip.into(), json!({})).await.is_err());
        }
    }
}
