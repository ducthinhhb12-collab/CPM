#[cfg(feature = "ssr")]
#[tokio::main]
async fn main() {
    use axum::Router;
    use cpm::{
        api::{api_router, ApiState},
        app::CpmApp,
    };
    use leptos::prelude::*;
    use leptos_axum::{generate_route_list, LeptosRoutes};
    use sqlx::postgres::{PgListener, PgPoolOptions};
    use std::net::SocketAddr;
    use tower_http::{compression::CompressionLayer, cors::CorsLayer, trace::TraceLayer};

    tracing_subscriber::fmt()
        .with_env_filter(std::env::var("RUST_LOG").unwrap_or_else(|_| "cpm=info,tower_http=info".into()))
        .init();

    let database_url = std::env::var("DATABASE_URL")
        .expect("DATABASE_URL must be configured for PostgreSQL connection");

    let db = PgPoolOptions::new()
        .max_connections(25)
        .connect(&database_url)
        .await
        .expect("Failed to connect to PostgreSQL");

    // Spawn real-time PostgreSQL LISTEN/NOTIFY watcher for continuous backup & audit triggers
    let listener_pool = db.clone();
    tokio::spawn(async move {
        match PgListener::connect_with(&listener_pool).await {
            Ok(mut listener) => {
                if let Err(err) = listener.listen("cpm_realtime_changes").await {
                    tracing::error!("Failed to subscribe to cpm_realtime_changes: {err}");
                    return;
                }
                tracing::info!("Subscribed to PostgreSQL real-time backup channel: cpm_realtime_changes");
                while let Ok(notification) = listener.recv().await {
                    tracing::info!(
                        channel = notification.channel(),
                        payload = notification.payload(),
                        "Real-time PostgreSQL mutation event received for backup pipeline"
                    );
                }
            }
            Err(err) => tracing::error!("PgListener initialization error: {err}"),
        }
    });

    let leptos_options = get_configuration(None)
        .map(|c| c.leptos_options)
        .unwrap_or_else(|_| LeptosOptions::builder().output_name("cpm").build());
    let routes = generate_route_list(CpmApp);

    let app = Router::new()
        .nest("/api", api_router(ApiState { db }))
        .leptos_routes(&leptos_options, routes, {
            let opts = leptos_options.clone();
            move || {
                view! {
                    <!DOCTYPE html>
                    <html lang="en">
                        <head>
                            <meta charset="utf-8" />
                            <meta name="viewport" content="width=device-width, initial-scale=1" />
                            <AutoReload options=opts.clone() />
                            <HydrationScripts options=opts.clone() />
                        </head>
                        <body>
                            <CpmApp />
                        </body>
                    </html>
                }
            }
        })
        .fallback(leptos_axum::file_and_error_handler::<LeptosOptions, _>(|_| {
            view! { <CpmApp /> }
        }))
        .layer(CompressionLayer::new())
        .layer(TraceLayer::new_for_http())
        .layer(CorsLayer::permissive())
        .with_state(leptos_options);

    let port: u16 = std::env::var("PORT")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(3000);
    let addr = SocketAddr::from(([0, 0, 0, 0], port));
    tracing::info!("CPM Rust/Leptos server listening on http://{addr}");

    let listener = tokio::net::TcpListener::bind(addr).await.unwrap();
    axum::serve(listener, app).await.unwrap();
}

#[cfg(not(feature = "ssr"))]
pub fn main() {}
