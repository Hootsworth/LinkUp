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

const QUERY: &[u8] = b"linkup/discover/2";
const REPLY: &[u8] = b"linkup/host/2";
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

// One new password-authenticated exchange per TCP connection, including restarts.
// No HTTP downgrade. A key is used for exactly one offer and one answer.
use ring::aead::{self, Aad, LessSafeKey, Nonce, UnboundKey};
use spake2::{Ed25519Group, Identity, Password, Spake2};
use std::io::{Error, ErrorKind, Result as IoResult};

const MAGIC: &[u8; 5] = b"LUP2\0";
const OFFER: u8 = 1;
const ANSWER: u8 = 2;

fn invalid() -> Error {
    Error::new(
        ErrorKind::InvalidData,
        "Secure LAN pairing failed. Check the code and update both apps.",
    )
}

async fn handshake(stream: &mut TcpStream, code: &str, client: bool) -> IoResult<LessSafeKey> {
    let viewer = Identity::new(b"LinkUp LAN v2 viewer");
    let host = Identity::new(b"LinkUp LAN v2 host");
    let password = Password::new(code.as_bytes());
    if client {
        stream.write_all(MAGIC).await?;
    } else {
        let mut prefix = [0; 5];
        stream.read_exact(&mut prefix).await?;
        if &prefix != MAGIC {
            return Err(invalid());
        }
    }
    let (state, hello) = if client {
        Spake2::<Ed25519Group>::start_a(&password, &viewer, &host)
    } else {
        Spake2::<Ed25519Group>::start_b(&password, &viewer, &host)
    };
    stream.write_all(&hello).await?;
    let mut peer = vec![0; hello.len()];
    stream.read_exact(&mut peer).await?;
    let shared = state.finish(&peer).map_err(|_| invalid())?;
    let key = UnboundKey::new(&aead::CHACHA20_POLY1305, &shared).map_err(|_| invalid())?;
    Ok(LessSafeKey::new(key))
}

async fn send_frame(
    stream: &mut TcpStream,
    key: &LessSafeKey,
    direction: u8,
    value: &Value,
) -> IoResult<()> {
    let mut bytes = serde_json::to_vec(value)?;
    if bytes.len() > LIMIT {
        return Err(invalid());
    }
    key.seal_in_place_append_tag(
        Nonce::assume_unique_for_key([direction; 12]),
        Aad::from(MAGIC),
        &mut bytes,
    )
    .map_err(|_| invalid())?;
    stream.write_u32(bytes.len() as u32).await?;
    stream.write_all(&bytes).await
}

async fn read_frame(stream: &mut TcpStream, key: &LessSafeKey, direction: u8) -> IoResult<Value> {
    let len = stream.read_u32().await? as usize;
    if !(16..=LIMIT + 16).contains(&len) {
        return Err(invalid());
    }
    let mut bytes = vec![0; len];
    stream.read_exact(&mut bytes).await?;
    let plain = key
        .open_in_place(
            Nonce::assume_unique_for_key([direction; 12]),
            Aad::from(MAGIC),
            &mut bytes,
        )
        .map_err(|_| invalid())?;
    Ok(serde_json::from_slice(plain)?)
}

#[tauri::command]
pub async fn pair_lan(ip: String, mut offer: Value) -> Result<Value, String> {
    let ip = ip
        .parse::<Ipv4Addr>()
        .map_err(|_| "Enter an IPv4 address")?;
    if !local(ip.into()) {
        return Err("Use WSS outside your LAN".into());
    }
    let code = offer
        .as_object_mut()
        .and_then(|o| o.remove("code"))
        .ok_or("Missing pairing code")?;
    let code = code
        .as_str()
        .filter(|c| !c.is_empty())
        .ok_or("Missing pairing code")?;
    let wait = if offer["restart"] == true { 12 } else { 50 };
    timeout(Duration::from_secs(wait), async {
        let mut stream = TcpStream::connect((ip, 8081)).await?;
        let key = handshake(&mut stream, code, true).await?;
        send_frame(&mut stream, &key, OFFER, &offer).await?;
        read_frame(&mut stream, &key, ANSWER).await
    })
    .await
    .map_err(|_| "LAN pairing timed out")?
    .map_err(|_| invalid().to_string())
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
    let Ok(Ok((key, mut offer))) = timeout(Duration::from_secs(5), async {
        let key = handshake(&mut stream, &code, false).await?;
        let offer = read_frame(&mut stream, &key, OFFER).await?;
        Ok::<_, Error>((key, offer))
    })
    .await
    else {
        return;
    };
    let mut answer = json!({"rejected": true});
    if offer["sdp"]["type"] == "offer" && offer.is_object() {
        offer["code"] = json!(code);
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
    let _ = timeout(
        Duration::from_secs(3),
        send_frame(&mut stream, &key, ANSWER, &answer),
    )
    .await;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn secure_pairing_requires_matching_codes() {
        for matches in [true, false] {
            let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
            let addr = listener.local_addr().unwrap();
            let viewer = tokio::spawn(async move {
                let mut s = TcpStream::connect(addr).await.unwrap();
                let key = handshake(&mut s, "123456789", true).await.unwrap();
                send_frame(&mut s, &key, OFFER, &json!({"sdp":"x".repeat(24000)}))
                    .await
                    .unwrap();
                read_frame(&mut s, &key, ANSWER).await
            });
            let (mut s, _) = listener.accept().await.unwrap();
            let key = handshake(
                &mut s,
                if matches { "123456789" } else { "987654321" },
                false,
            )
            .await
            .unwrap();
            let result = read_frame(&mut s, &key, OFFER).await;
            if matches {
                assert_eq!(result.unwrap()["sdp"], "x".repeat(24000));
                send_frame(&mut s, &key, ANSWER, &json!({"accepted":true}))
                    .await
                    .unwrap();
                assert_eq!(viewer.await.unwrap().unwrap()["accepted"], true);
            } else {
                assert!(result.is_err());
                drop(s);
                assert!(viewer.await.unwrap().is_err());
            }
        }
    }

    #[tokio::test]
    async fn reject_plaintext_and_oversized_packets() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let mut viewer = TcpStream::connect(listener.local_addr().unwrap())
            .await
            .unwrap();
        let (mut peer, _) = listener.accept().await.unwrap();
        viewer.write_all(b"POST ").await.unwrap();
        assert!(handshake(&mut peer, "123456789", false).await.is_err());
        let (a, b) = tokio::join!(
            handshake(&mut viewer, "123456789", true),
            handshake(&mut peer, "123456789", false)
        );
        let _ = a.unwrap();
        viewer.write_u32(u32::MAX).await.unwrap();
        assert!(read_frame(&mut peer, &b.unwrap(), OFFER).await.is_err());
    }

    #[tokio::test]
    async fn reject_non_lan_destinations() {
        for ip in ["8.8.8.8", "example.org", "127.0.0.1:443"] {
            assert!(pair_lan(ip.into(), json!({})).await.is_err());
        }
    }
}
