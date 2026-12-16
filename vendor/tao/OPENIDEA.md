# tao (patched copy)

Source of `tao` 0.38.0 from crates.io (https://github.com/tauri-apps/tao, Apache-2.0 / MIT).

Changes in this copy, all in `src/platform_impl/macos/`:

- `window.rs`: `TaoWindow` ignores `cancel:` / `cancelOperation:` commands while in full screen, so
  an Esc the webview leaves unhandled no longer takes the window out of full screen.
- `window_delegate.rs`: `restore_state_from_fullscreen` skips restoring the style mask when the
  content view is not in the window (AppKit is moving it to a full screen Space of its own, e.g.
  Move Tab to New Window) or the window is in full screen again.

Re-apply these on top of a newer tao, or remove this directory and the `[patch.crates-io]` entry in
the root `Cargo.toml` once tao handles both cases.
