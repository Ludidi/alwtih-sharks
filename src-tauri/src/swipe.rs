// Observe only the main window. Route Option + vertical swipes here so they
// also work over the separate Wry browser, without injecting code into pages.
use block2::RcBlock;
use objc2::{rc::Retained, runtime::AnyObject};
use objc2_app_kit::{
    NSEvent, NSEventMask, NSEventModifierFlags as Flags, NSEventPhase as Phase, NSWindow,
};
use std::{
    cell::{Cell, RefCell},
    ptr::NonNull,
};
use tauri::{Emitter, Manager};

thread_local! {
    static MONITOR: RefCell<Option<Retained<AnyObject>>> = const { RefCell::new(None) };
}

pub fn install(app: &tauri::App) {
    let Some(main) = app.get_webview_window("main") else {
        return;
    };
    let Ok(window) = main.ns_window() else { return };
    // SAFETY: setup runs on the main thread; the live window is owned by Tauri.
    let number = unsafe { &*window.cast::<NSWindow>() }.windowNumber();
    let handle = app.handle().clone();
    let vertical = Cell::new(None);
    let block = RcBlock::new(move |event: NonNull<NSEvent>| {
        // SAFETY: AppKit supplies a live NSEvent for the duration of this callback.
        let scroll = unsafe { event.as_ref() };
        if scroll.windowNumber() == number {
            let phase = scroll.phase();
            let momentum = scroll.momentumPhase();
            if phase.contains(Phase::Began) {
                vertical.set(None);
            }
            let signal = if phase.contains(Phase::Began) {
                Some("begin")
            } else if phase.contains(Phase::Cancelled) {
                Some("cancel")
            } else if phase.contains(Phase::Ended) || momentum.contains(Phase::Began) {
                Some("end")
            } else if momentum.contains(Phase::Ended) {
                Some("idle")
            } else {
                None
            };
            if let Some(signal) = signal {
                let _ = handle.emit_to("main", "sharks-swipe-phase", signal);
            }
            if scroll.hasPreciseScrollingDeltas() && (!phase.is_empty() || !momentum.is_empty()) {
                let dx = scroll.scrollingDeltaX();
                let dy = scroll.scrollingDeltaY();
                let flags = scroll.modifierFlags();
                if phase.intersects(Phase::Began | Phase::Changed)
                    && vertical.get().is_none()
                    && (dx != 0.0 || dy != 0.0)
                {
                    vertical.set(Some(
                        flags.contains(Flags::Option)
                            && !flags.intersects(Flags::Command | Flags::Control | Flags::Shift)
                            && dy.abs() > dx.abs() * 2.5,
                    ));
                }
                if vertical.get() == Some(true) {
                    if phase.intersects(Phase::Began | Phase::Changed) {
                        let up = if scroll.isDirectionInvertedFromDevice() {
                            -dy
                        } else {
                            dy
                        };
                        let _ = handle.emit_to("main", "sharks-vertical-delta", (dx, up));
                    }
                    // Keep the gesture, including its inertial tail, out of the page.
                    return std::ptr::null_mut();
                }
            }
        }
        event.as_ptr()
    });
    // SAFETY: a local monitor runs on the main thread and returns its original event unchanged.
    let token = unsafe {
        NSEvent::addLocalMonitorForEventsMatchingMask_handler(NSEventMask::ScrollWheel, &block)
    };
    MONITOR.set(token);
}

pub fn remove() {
    if let Some(token) = MONITOR.take() {
        // SAFETY: the token was created above, and is removed at most once.
        unsafe { NSEvent::removeMonitor(&token) }
    }
}
