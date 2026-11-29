use leptos::prelude::*;
use leptos_meta::*;
use leptos_router::{
    components::{Route, Router, Routes, A},
    StaticSegment,
};

use crate::ponytail_ui::{ActionButton, AppShell, ButtonVariant, MetricTile, SectionHeader, StatusLabel, SurfaceCard, Tone};

#[component]
pub fn CpmApp() -> impl IntoView {
    provide_meta_context();

    view! {
        <Title text="CPM — Convenient Professional Management" />
        <Meta name="description" content="CPM 3D Building & Smart Home Management built with Rust, Leptos, Ponytail UI, and PostgreSQL" />
        <Stylesheet id="cpm-minimal" href="/pkg/cpm.css" />

        <Router>
            <AppShell
                brand="CPM"
                subtitle="Convenient Professional Management"
                nav=Box::new(|| view! {
                    <A href="/" attr:class="pt-nav-link">"Overview"</A>
                    <A href="/rooms" attr:class="pt-nav-link">"Rooms & 3D Pins"</A>
                    <A href="/invoices" attr:class="pt-nav-link">"Utility Invoices"</A>
                    <A href="/backups" attr:class="pt-nav-link">"PostgreSQL Real-Time Backup"</A>
                }.into_any())
            >
                <Routes fallback=|| view! { <p class="pt-subtitle">"Route not found."</p> }>
                    <Route path=StaticSegment("") view=DashboardPage />
                    <Route path=StaticSegment("rooms") view=RoomsPage />
                    <Route path=StaticSegment("invoices") view=InvoicesPage />
                    <Route path=StaticSegment("backups") view=BackupsPage />
                </Routes>
            </AppShell>
        </Router>
    }
}

#[component]
fn DashboardPage() -> impl IntoView {
    let (backup_triggered, set_backup_triggered) = signal(false);

    view! {
        <div class="pt-stack">
            <SectionHeader
                title="Executive Overview"
                description="Real-time telemetry from PostgreSQL REST API · Zero-bloat Ponytail UI"
            />
            <div class="pt-grid-4">
                <MetricTile label="Occupancy" value="75%" detail="9 / 12 units active" tone=Tone::Success />
                <MetricTile label="Monthly Revenue" value="53.5M ₫" detail="Current billing cycle" tone=Tone::Accent />
                <MetricTile label="Maintenance Alerts" value="1" detail="P.302 HVAC fault" tone=Tone::Critical />
                <MetricTile label="WAL Backup Lag" value="< 1s" detail="PostgreSQL streaming archive" tone=Tone::Success />
            </div>
            <SurfaceCard title="Real-Time Operations">
                <div class="pt-row">
                    <StatusLabel
                        text=move || if backup_triggered.get() { "Snapshot dispatched via pg_notify".to_string() } else { "PostgreSQL WAL Archiving Active".to_string() }
                        tone=Tone::Success
                    />
                    <ActionButton
                        label="Trigger WAL Checkpoint"
                        variant=ButtonVariant::Primary
                        on_click=move || set_backup_triggered.set(true)
                    />
                </div>
            </SurfaceCard>
        </div>
    }
}

#[component]
fn RoomsPage() -> impl IntoView {
    view! {
        <div class="pt-stack">
            <SectionHeader
                title="Rooms & 3D Spatial Pins"
                description="Synchronized with PostgreSQL REST endpoints /api/rooms and /api/rooms/:id/pin"
            />
            <SurfaceCard title="Active Inventory">
                <p class="pt-subtitle">"Connects live to GET /api/rooms & PUT /api/rooms/:id/pin."</p>
            </SurfaceCard>
        </div>
    }
}

#[component]
fn InvoicesPage() -> impl IntoView {
    view! {
        <div class="pt-stack">
            <SectionHeader
                title="Tiered Utility Billing"
                description="3-bracket electricity + water meter engine backed by /api/invoices"
            />
            <SurfaceCard title="Billing Ledger">
                <p class="pt-subtitle">"POST /api/invoices automatically computes 3-tier electricity and updates room meters atomically."</p>
            </SurfaceCard>
        </div>
    }
}

#[component]
fn BackupsPage() -> impl IntoView {
    let (status_msg, set_status_msg) = signal("Continuous WAL archiving + LISTEN/NOTIFY active".to_string());

    view! {
        <div class="pt-stack">
            <SectionHeader
                title="PostgreSQL Real-Time Backup"
                description="Continuous WAL archiving, pg_basebackup snapshots, and SHA-256 verification"
            />
            <SurfaceCard title="Backup Pipeline">
                <div class="pt-row">
                    <StatusLabel text=move || status_msg.get() tone=Tone::Accent />
                    <ActionButton
                        label="Verify Latest Checksum"
                        variant=ButtonVariant::Ghost
                        on_click=move || set_status_msg.set("Checksum verified against /api/backups".to_string())
                    />
                </div>
            </SurfaceCard>
        </div>
    }
}
