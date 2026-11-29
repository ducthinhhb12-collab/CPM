use leptos::prelude::*;

/// Ponytail Minimalist UI Component Kit for Leptos
/// Zero-bloat, signal-driven primitives following Ponytail's composition discipline:
/// reusable structural tokens, single-pass reactive updates, and strict typographic hierarchy.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ButtonVariant {
    Primary,
    Ghost,
    Danger,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Tone {
    Neutral,
    Success,
    Warning,
    Critical,
    Accent,
}

impl Tone {
    pub fn class_name(self) -> &'static str {
        match self {
            Tone::Neutral => "pt-tone-neutral",
            Tone::Success => "pt-tone-success",
            Tone::Warning => "pt-tone-warning",
            Tone::Critical => "pt-tone-critical",
            Tone::Accent => "pt-tone-accent",
        }
    }
}

#[component]
pub fn AppShell(
    #[prop(into)] brand: String,
    #[prop(into)] subtitle: String,
    nav: Children,
    children: Children,
) -> impl IntoView {
    view! {
        <div class="pt-shell">
            <aside class="pt-sidebar">
                <div class="pt-brand">
                    <span class="pt-brand-mark">{brand}</span>
                    <span class="pt-brand-sub">{subtitle}</span>
                </div>
                <nav class="pt-nav" aria-label="CPM Navigation">
                    {nav()}
                </nav>
            </aside>
            <main class="pt-main">
                {children()}
            </main>
        </div>
    }
}

#[component]
pub fn SectionHeader(
    #[prop(into)] title: String,
    #[prop(optional, into)] description: String,
) -> impl IntoView {
    view! {
        <header class="pt-section-header">
            <div>
                <h1 class="pt-title">{title}</h1>
                {(!description.is_empty()).then(|| view! {
                    <p class="pt-subtitle">{description}</p>
                })}
            </div>
        </header>
    }
}

#[component]
pub fn SurfaceCard(
    #[prop(optional, into)] title: String,
    children: Children,
) -> impl IntoView {
    view! {
        <section class="pt-card">
            {(!title.is_empty()).then(|| view! {
                <div class="pt-card-head">
                    <h2 class="pt-card-title">{title}</h2>
                </div>
            })}
            <div class="pt-card-body">
                {children()}
            </div>
        </section>
    }
}

#[component]
pub fn MetricTile(
    #[prop(into)] label: String,
    #[prop(into)] value: String,
    #[prop(optional, into)] detail: String,
    #[prop(default = Tone::Neutral)] tone: Tone,
) -> impl IntoView {
    view! {
        <div class="pt-metric">
            <span class="pt-metric-label">{label}</span>
            <strong class=format!("pt-metric-value {}", tone.class_name())>{value}</strong>
            {(!detail.is_empty()).then(|| view! {
                <span class="pt-metric-detail">{detail}</span>
            })}
        </div>
    }
}

#[component]
pub fn StatusLabel(
    #[prop(into)] text: String,
    #[prop(default = Tone::Neutral)] tone: Tone,
) -> impl IntoView {
    view! {
        <span class=format!("pt-status {}", tone.class_name())>{text}</span>
    }
}

#[component]
pub fn ActionButton(
    #[prop(into)] label: String,
    #[prop(default = ButtonVariant::Primary)] variant: ButtonVariant,
    on_click: impl Fn() + 'static,
) -> impl IntoView {
    let cls = match variant {
        ButtonVariant::Primary => "pt-btn pt-btn-primary",
        ButtonVariant::Ghost => "pt-btn pt-btn-ghost",
        ButtonVariant::Danger => "pt-btn pt-btn-danger",
    };

    view! {
        <button type="button" class=cls on:click=move |_| on_click()>
            {label}
        </button>
    }
}
