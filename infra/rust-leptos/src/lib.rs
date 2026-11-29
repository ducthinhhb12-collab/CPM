pub mod app;
pub mod models;
pub mod ponytail_ui;

#[cfg(feature = "ssr")]
pub mod api;

#[cfg(feature = "hydrate")]
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn hydrate() {
    use crate::app::CpmApp;
    console_error_panic_hook::set_once();
    leptos::mount::hydrate_body(CpmApp);
}
