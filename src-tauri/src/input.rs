#[cfg(target_os = "macos")]
mod macos {
    use std::sync::atomic::{AtomicBool, Ordering};

    static LEFT_DOWN: AtomicBool = AtomicBool::new(false);
    static RIGHT_DOWN: AtomicBool = AtomicBool::new(false);

    #[repr(C)]
    #[derive(Clone, Copy, Debug)]
    pub struct CGPoint {
        pub x: f64,
        pub y: f64,
    }

    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGMainDisplayID() -> u32;
        fn CGDisplayPixelsWide(display: u32) -> usize;
        fn CGDisplayPixelsHigh(display: u32) -> usize;
        fn CGEventCreateMouseEvent(
            source: *mut std::ffi::c_void,
            mouse_type: u32,
            mouse_cursor_position: CGPoint,
            mouse_button: u32,
        ) -> *mut std::ffi::c_void;
        fn CGEventCreateKeyboardEvent(
            source: *mut std::ffi::c_void,
            key: u16,
            key_down: bool,
        ) -> *mut std::ffi::c_void;
        fn CGEventCreateScrollWheelEvent(
            source: *mut std::ffi::c_void,
            units: u32,
            count: u32,
            first: i32,
            ...
        ) -> *mut std::ffi::c_void;
        fn CGEventPost(tap: u32, event: *mut std::ffi::c_void);
        fn CFRelease(cf: *mut std::ffi::c_void);
    }

    pub fn wheel(dx: i32, dy: i32) {
        unsafe {
            let event = CGEventCreateScrollWheelEvent(std::ptr::null_mut(), 0, 2, -dy, -dx);
            if !event.is_null() {
                CGEventPost(0, event);
                CFRelease(event);
            }
        }
    }

    pub fn move_mouse(x_norm: f64, y_norm: f64) {
        let display_id = unsafe { CGMainDisplayID() };
        let w = unsafe { CGDisplayPixelsWide(display_id) } as f64;
        let h = unsafe { CGDisplayPixelsHigh(display_id) } as f64;
        let pos = CGPoint {
            x: x_norm * (w - 1.0),
            y: y_norm * (h - 1.0),
        };

        let left_down = LEFT_DOWN.load(Ordering::Relaxed);
        let right_down = RIGHT_DOWN.load(Ordering::Relaxed);

        let mouse_type = if left_down {
            6 // kCGEventLeftMouseDragged
        } else if right_down {
            7 // kCGEventRightMouseDragged
        } else {
            5 // kCGEventMouseMoved
        };

        let event = unsafe { CGEventCreateMouseEvent(std::ptr::null_mut(), mouse_type, pos, 0) };
        if !event.is_null() {
            unsafe {
                CGEventPost(0, event); // kCGHIDEventTap = 0
                CFRelease(event);
            }
        }
    }

    pub fn click_mouse(button: u8, down: bool, x_norm: f64, y_norm: f64) {
        let display_id = unsafe { CGMainDisplayID() };
        let w = unsafe { CGDisplayPixelsWide(display_id) } as f64;
        let h = unsafe { CGDisplayPixelsHigh(display_id) } as f64;
        let pos = CGPoint {
            x: x_norm * (w - 1.0),
            y: y_norm * (h - 1.0),
        };

        let (mouse_type, mouse_btn) = match button {
            0 => {
                LEFT_DOWN.store(down, Ordering::Relaxed);
                if down {
                    (1, 0)
                } else {
                    (2, 0)
                } // LeftMouseDown, LeftMouseUp
            }
            1 => {
                RIGHT_DOWN.store(down, Ordering::Relaxed);
                if down {
                    (3, 1)
                } else {
                    (4, 1)
                } // RightMouseDown, RightMouseUp
            }
            _ => {
                if down {
                    (25, 2)
                } else {
                    (26, 2)
                } // OtherMouseDown, OtherMouseUp
            }
        };

        let event =
            unsafe { CGEventCreateMouseEvent(std::ptr::null_mut(), mouse_type, pos, mouse_btn) };
        if !event.is_null() {
            unsafe {
                CGEventPost(0, event); // kCGHIDEventTap = 0
                CFRelease(event);
            }
        }
    }

    pub fn key_event(keycode: u16, down: bool) {
        let mac_keycode = map_vk_to_macos(keycode);
        if mac_keycode == 0 && keycode != 65 {
            // Let 'A' key (code 65) map to mac keycode 0. All other 0 mapping returns should be skipped.
            return;
        }
        let event = unsafe { CGEventCreateKeyboardEvent(std::ptr::null_mut(), mac_keycode, down) };
        if !event.is_null() {
            unsafe {
                CGEventPost(0, event);
                CFRelease(event);
            }
        }
    }

    fn map_vk_to_macos(vk: u16) -> u16 {
        match vk {
            65 => 0,            // A
            66 => 11,           // B
            67 => 8,            // C
            68 => 2,            // D
            69 => 14,           // E
            70 => 3,            // F
            71 => 5,            // G
            72 => 4,            // H
            73 => 34,           // I
            74 => 38,           // J
            75 => 40,           // K
            76 => 37,           // L
            77 => 46,           // M
            78 => 45,           // N
            79 => 31,           // O
            80 => 35,           // P
            81 => 12,           // Q
            82 => 15,           // R
            83 => 1,            // S
            84 => 17,           // T
            85 => 32,           // U
            86 => 9,            // V
            87 => 13,           // W
            88 => 7,            // X
            89 => 16,           // Y
            90 => 6,            // Z
            48 => 29,           // 0
            49 => 18,           // 1
            50 => 19,           // 2
            51 => 20,           // 3
            52 => 21,           // 4
            53 => 23,           // 5
            54 => 22,           // 6
            55 => 26,           // 7
            56 => 28,           // 8
            57 => 25,           // 9
            13 => 36,           // Enter
            32 => 49,           // Space
            8 => 51,            // Backspace
            27 => 53,           // Escape
            9 => 48,            // Tab
            16 => 56,           // Shift
            17 => 59,           // Control
            18 => 58,           // Option / Alt
            91 | 92 | 93 => 55, // Windows Key / Command
            37 => 123,          // ArrowLeft
            39 => 124,          // ArrowRight
            40 => 125,          // ArrowDown
            38 => 126,          // ArrowUp
            186 => 41,
            187 => 24,
            188 => 43,
            189 => 27,
            190 => 47,
            191 => 44,
            192 => 50,
            219 => 33,
            220 => 42,
            221 => 30,
            222 => 39,
            33 => 116,
            34 => 121,
            35 => 119,
            36 => 115,
            46 => 117,
            112..=123 => {
                [122, 120, 99, 118, 96, 97, 98, 100, 101, 109, 103, 111][(vk - 112) as usize]
            }
            _ => 0,
        }
    }
}

#[cfg(target_os = "windows")]
mod windows {
    use std::mem;
    pub fn wheel(dx: i32, dy: i32) {
        use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
            MOUSEEVENTF_HWHEEL, MOUSEEVENTF_WHEEL,
        };
        for (value, flags) in [(-dy, MOUSEEVENTF_WHEEL), (dx, MOUSEEVENTF_HWHEEL)] {
            if value == 0 {
                continue;
            }
            unsafe {
                let mut input: INPUT = mem::zeroed();
                input.r#type = INPUT_MOUSE;
                input.Anonymous.mi.dwFlags = flags;
                input.Anonymous.mi.mouseData = value as u32;
                SendInput(1, &input, mem::size_of::<INPUT>() as i32);
            }
        }
    }
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_KEYBOARD, INPUT_MOUSE, KEYBDINPUT, KEYEVENTF_KEYUP,
        MOUSEEVENTF_ABSOLUTE, MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP, MOUSEEVENTF_MIDDLEDOWN,
        MOUSEEVENTF_MIDDLEUP, MOUSEEVENTF_MOVE, MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP,
        MOUSEINPUT,
    };

    pub fn move_mouse(x_norm: f64, y_norm: f64) {
        unsafe {
            // Map 0.0..1.0 coordinate to 0..65535 coordinate expected by MOUSEEVENTF_ABSOLUTE
            let x = (x_norm * 65535.0) as i32;
            let y = (y_norm * 65535.0) as i32;

            let mut input = INPUT {
                r#type: INPUT_MOUSE,
                Anonymous: mem::zeroed(),
            };

            input.Anonymous.mi = MOUSEINPUT {
                dx: x,
                dy: y,
                mouseData: 0,
                dwFlags: MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE,
                time: 0,
                dwExtraInfo: 0,
            };

            SendInput(1, &input, mem::size_of::<INPUT>() as i32);
        }
    }

    pub fn click_mouse(button: u8, down: bool, x_norm: f64, y_norm: f64) {
        unsafe {
            // First move to coordinate
            move_mouse(x_norm, y_norm);

            let dw_flags = match button {
                0 => {
                    if down {
                        MOUSEEVENTF_LEFTDOWN
                    } else {
                        MOUSEEVENTF_LEFTUP
                    }
                }
                1 => {
                    if down {
                        MOUSEEVENTF_RIGHTDOWN
                    } else {
                        MOUSEEVENTF_RIGHTUP
                    }
                }
                _ => {
                    if down {
                        MOUSEEVENTF_MIDDLEDOWN
                    } else {
                        MOUSEEVENTF_MIDDLEUP
                    }
                }
            };

            let mut input = INPUT {
                r#type: INPUT_MOUSE,
                Anonymous: mem::zeroed(),
            };

            input.Anonymous.mi = MOUSEINPUT {
                dx: 0,
                dy: 0,
                mouseData: 0,
                dwFlags: dw_flags,
                time: 0,
                dwExtraInfo: 0,
            };

            SendInput(1, &input, mem::size_of::<INPUT>() as i32);
        }
    }

    pub fn key_event(keycode: u16, down: bool) {
        unsafe {
            let mut input = INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: mem::zeroed(),
            };

            input.Anonymous.ki = KEYBDINPUT {
                wVk: keycode,
                wScan: 0,
                dwFlags: if down { 0 } else { KEYEVENTF_KEYUP },
                time: 0,
                dwExtraInfo: 0,
            };

            SendInput(1, &input, mem::size_of::<INPUT>() as i32);
        }
    }
}

// Public API exports
#[cfg(target_os = "macos")]
pub use macos::{click_mouse, key_event, move_mouse, wheel};

#[cfg(target_os = "windows")]
pub use windows::{click_mouse, key_event, move_mouse, wheel};

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
mod fallback {
    use rdev::{display_size, simulate, Button, EventType, Key};
    pub fn wheel(dx: i32, dy: i32) {
        let ticks = |v: i32| {
            if v == 0 {
                0
            } else {
                i64::from(v.signum() * (v.abs() / 100).max(1))
            }
        };
        let _ = simulate(&EventType::Wheel {
            delta_x: ticks(dx),
            delta_y: ticks(-dy),
        });
    }
    pub fn move_mouse(x: f64, y: f64) {
        if let Ok((width, height)) = display_size() {
            let _ = simulate(&EventType::MouseMove {
                x: x * width.saturating_sub(1) as f64,
                y: y * height.saturating_sub(1) as f64,
            });
        }
    }
    pub fn click_mouse(button: u8, down: bool, x: f64, y: f64) {
        move_mouse(x, y);
        let button = match button {
            0 => Button::Left,
            1 => Button::Right,
            _ => Button::Middle,
        };
        let _ = simulate(&if down {
            EventType::ButtonPress(button)
        } else {
            EventType::ButtonRelease(button)
        });
    }
    pub fn key_event(keycode: u16, down: bool) {
        let key = match keycode {
            8 => Key::Backspace,
            9 => Key::Tab,
            13 => Key::Return,
            16 => Key::ShiftLeft,
            17 => Key::ControlLeft,
            18 => Key::Alt,
            20 => Key::CapsLock,
            27 => Key::Escape,
            32 => Key::Space,
            33 => Key::PageUp,
            34 => Key::PageDown,
            35 => Key::End,
            36 => Key::Home,
            37 => Key::LeftArrow,
            38 => Key::UpArrow,
            39 => Key::RightArrow,
            40 => Key::DownArrow,
            45 => Key::Insert,
            46 => Key::Delete,
            48 => Key::Num0,
            49 => Key::Num1,
            50 => Key::Num2,
            51 => Key::Num3,
            52 => Key::Num4,
            53 => Key::Num5,
            54 => Key::Num6,
            55 => Key::Num7,
            56 => Key::Num8,
            57 => Key::Num9,
            65 => Key::KeyA,
            66 => Key::KeyB,
            67 => Key::KeyC,
            68 => Key::KeyD,
            69 => Key::KeyE,
            70 => Key::KeyF,
            71 => Key::KeyG,
            72 => Key::KeyH,
            73 => Key::KeyI,
            74 => Key::KeyJ,
            75 => Key::KeyK,
            76 => Key::KeyL,
            77 => Key::KeyM,
            78 => Key::KeyN,
            79 => Key::KeyO,
            80 => Key::KeyP,
            81 => Key::KeyQ,
            82 => Key::KeyR,
            83 => Key::KeyS,
            84 => Key::KeyT,
            85 => Key::KeyU,
            86 => Key::KeyV,
            87 => Key::KeyW,
            88 => Key::KeyX,
            89 => Key::KeyY,
            90 => Key::KeyZ,
            91 => Key::MetaLeft,
            92 => Key::MetaRight,
            112 => Key::F1,
            113 => Key::F2,
            114 => Key::F3,
            115 => Key::F4,
            116 => Key::F5,
            117 => Key::F6,
            118 => Key::F7,
            119 => Key::F8,
            120 => Key::F9,
            121 => Key::F10,
            122 => Key::F11,
            123 => Key::F12,
            186 => Key::SemiColon,
            187 => Key::Equal,
            188 => Key::Comma,
            189 => Key::Minus,
            190 => Key::Dot,
            191 => Key::Slash,
            192 => Key::BackQuote,
            219 => Key::LeftBracket,
            220 => Key::BackSlash,
            221 => Key::RightBracket,
            222 => Key::Quote,
            _ => return,
        };
        let _ = simulate(&if down {
            EventType::KeyPress(key)
        } else {
            EventType::KeyRelease(key)
        });
    }
}
#[cfg(not(any(target_os = "macos", target_os = "windows")))]
pub use fallback::{click_mouse, key_event, move_mouse, wheel};
