// Query only the session that launched LinkUp. Never switch sessions, unlock
// Windows, or change machine-wide display and sleep policies.
#[tauri::command]
pub fn desktop_state(sharing: bool) -> &'static str {
    #[cfg(target_os = "windows")]
    {
        use windows_sys::Win32::{
            System::{
                Power::{SetThreadExecutionState, ES_SYSTEM_REQUIRED},
                RemoteDesktop::{
                    WTSActive, WTSConnectState, WTSFreeMemory, WTSQuerySessionInformationW,
                    WTS_CURRENT_SESSION,
                },
            },
            UI::WindowsAndMessaging::{GetSystemMetrics, SM_REMOTESESSION},
        };
        // SAFETY: WTS owns this buffer. Check the returned length, copy its
        // scalar value before freeing it, and never retain a pointer to it.
        unsafe {
            let remote = GetSystemMetrics(SM_REMOTESESSION) != 0;
            let mut buf = std::ptr::null_mut();
            let mut len = 0;
            let ok = WTSQuerySessionInformationW(
                0,
                WTS_CURRENT_SESSION,
                WTSConnectState,
                &mut buf,
                &mut len,
            );
            if ok != 0 && !buf.is_null() {
                let active = len >= 4 && buf.cast::<i32>().read_unaligned() == WTSActive;
                WTSFreeMemory(buf.cast());
                if !active {
                    return "disconnected";
                }
            } else if remote {
                return "disconnected";
            }
            // A pulse resets the system idle timer only. No persistent flag,
            // display override, or inhibition of an explicit sleep request.
            if sharing {
                SetThreadExecutionState(ES_SYSTEM_REQUIRED);
            }
            if remote {
                return "rdp";
            }
        }
    }
    let _ = sharing;
    "local"
}
