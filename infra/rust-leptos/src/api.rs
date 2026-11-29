use axum::{
    extract::{Path, State},
    http::StatusCode,
    routing::{delete, get, patch, post, put},
    Json, Router,
};
use sqlx::PgPool;
use uuid::Uuid;

use crate::models::{
    calculate_invoice_total, BackupAuditRecord, CreateInvoicePayload, CreateRoomPayload,
    CreateTicketPayload, Invoice, MaintenanceTicket, Room, Tenant, UpdatePinPayload,
    UpdateStatusPayload,
};

#[derive(Clone)]
pub struct ApiState {
    pub db: PgPool,
}

pub fn api_router(state: ApiState) -> Router {
    Router::new()
        .route("/health", get(health_check))
        .route("/rooms", get(list_rooms).post(create_room))
        .route("/rooms/:id", delete(delete_room))
        .route("/rooms/:id/pin", post(update_room_pin).put(update_room_pin))
        .route("/rooms/:id/status", patch(update_room_status))
        .route("/tenants", get(list_tenants))
        .route("/invoices", get(list_invoices).post(create_invoice))
        .route("/invoices/:id/pay", post(mark_invoice_paid))
        .route("/maintenance", get(list_tickets).post(create_ticket))
        .route("/backups", get(list_backups))
        .route("/backups/trigger", post(trigger_realtime_backup))
        .with_state(state)
}

async fn health_check(State(state): State<ApiState>) -> Result<Json<serde_json::Value>, StatusCode> {
    sqlx::query_scalar::<_, i32>("SELECT 1")
        .fetch_one(&state.db)
        .await
        .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?;

    Ok(Json(serde_json::json!({
        "service": "CPM (Convenient Professional Management)",
        "engine": "rust-axum-leptos-ponytail",
        "database": "postgresql-connected",
        "status": "healthy"
    })))
}

async fn list_rooms(State(state): State<ApiState>) -> Result<Json<Vec<Room>>, StatusCode> {
    let rooms = sqlx::query_as::<_, Room>(
        "SELECT id, building_id, floor, room_number, name, type, area, monthly_rent, status, pin_x, pin_y, pin_z, updated_at
         FROM rooms ORDER BY floor ASC, room_number ASC",
    )
    .fetch_all(&state.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok(Json(rooms))
}

async fn create_room(
    State(state): State<ApiState>,
    Json(payload): Json<CreateRoomPayload>,
) -> Result<(StatusCode, Json<Room>), StatusCode> {
    let id = format!("room-{}", Uuid::new_v4().simple());
    let room = sqlx::query_as::<_, Room>(
        "INSERT INTO rooms (id, building_id, floor, room_number, name, type, area, monthly_rent, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'trong')
         RETURNING id, building_id, floor, room_number, name, type, area, monthly_rent, status, pin_x, pin_y, pin_z, updated_at",
    )
    .bind(id)
    .bind(payload.building_id)
    .bind(payload.floor)
    .bind(payload.room_number)
    .bind(payload.name)
    .bind(payload.r#type)
    .bind(payload.area)
    .bind(payload.monthly_rent)
    .fetch_one(&state.db)
    .await
    .map_err(|_| StatusCode::BAD_REQUEST)?;

    Ok((StatusCode::CREATED, Json(room)))
}

async fn update_room_pin(
    State(state): State<ApiState>,
    Path(room_id): Path<String>,
    Json(payload): Json<UpdatePinPayload>,
) -> Result<Json<Room>, StatusCode> {
    let room = sqlx::query_as::<_, Room>(
        "UPDATE rooms
         SET pin_x = $1, pin_y = $2, pin_z = $3, updated_at = NOW()
         WHERE id = $4
         RETURNING id, building_id, floor, room_number, name, type, area, monthly_rent, status, pin_x, pin_y, pin_z, updated_at",
    )
    .bind(payload.pin_x)
    .bind(payload.pin_y)
    .bind(payload.pin_z)
    .bind(room_id)
    .fetch_one(&state.db)
    .await
    .map_err(|_| StatusCode::NOT_FOUND)?;

    Ok(Json(room))
}

async fn update_room_status(
    State(state): State<ApiState>,
    Path(room_id): Path<String>,
    Json(payload): Json<UpdateStatusPayload>,
) -> Result<Json<Room>, StatusCode> {
    if !matches!(payload.status.as_str(), "trong" | "da_thue" | "bao_tri" | "dat_coc") {
        return Err(StatusCode::BAD_REQUEST);
    }
    let room = sqlx::query_as::<_, Room>(
        "UPDATE rooms SET status = $1, updated_at = NOW()
         WHERE id = $2
         RETURNING id, building_id, floor, room_number, name, type, area, monthly_rent, status, pin_x, pin_y, pin_z, updated_at",
    )
    .bind(payload.status)
    .bind(room_id)
    .fetch_one(&state.db)
    .await
    .map_err(|_| StatusCode::NOT_FOUND)?;

    Ok(Json(room))
}

async fn delete_room(
    State(state): State<ApiState>,
    Path(room_id): Path<String>,
) -> Result<StatusCode, StatusCode> {
    let res = sqlx::query("DELETE FROM rooms WHERE id = $1")
        .bind(room_id)
        .execute(&state.db)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    if res.rows_affected() == 0 {
        return Err(StatusCode::NOT_FOUND);
    }
    Ok(StatusCode::NO_CONTENT)
}

async fn list_tenants(State(state): State<ApiState>) -> Result<Json<Vec<Tenant>>, StatusCode> {
    let tenants = sqlx::query_as::<_, Tenant>(
        "SELECT id, room_id, full_name, phone, email, cccd, status, move_in_date, created_at
         FROM tenants ORDER BY created_at DESC",
    )
    .fetch_all(&state.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok(Json(tenants))
}

async fn list_invoices(State(state): State<ApiState>) -> Result<Json<Vec<Invoice>>, StatusCode> {
    let invoices = sqlx::query_as::<_, Invoice>(
        "SELECT id, room_id, tenant_id, period, electricity_kwh, water_m3, total_amount, paid_amount, status, due_date, created_at
         FROM invoices ORDER BY created_at DESC",
    )
    .fetch_all(&state.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok(Json(invoices))
}

async fn create_invoice(
    State(state): State<ApiState>,
    Json(payload): Json<CreateInvoicePayload>,
) -> Result<(StatusCode, Json<Invoice>), StatusCode> {
    let id = format!("inv-{}", Uuid::new_v4().simple());
    let total = calculate_invoice_total(
        payload.monthly_rent,
        payload.electricity_kwh,
        payload.water_m3,
        payload.service_fees,
        payload.late_fee,
    );

    let inv = sqlx::query_as::<_, Invoice>(
        "INSERT INTO invoices (id, room_id, tenant_id, period, electricity_kwh, water_m3, total_amount, paid_amount, status, due_date)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 0, 'chua_thanh_toan', $8)
         RETURNING id, room_id, tenant_id, period, electricity_kwh, water_m3, total_amount, paid_amount, status, due_date, created_at",
    )
    .bind(id)
    .bind(payload.room_id)
    .bind(payload.tenant_id)
    .bind(payload.period)
    .bind(payload.electricity_kwh)
    .bind(payload.water_m3)
    .bind(total)
    .bind(payload.due_date)
    .fetch_one(&state.db)
    .await
    .map_err(|_| StatusCode::BAD_REQUEST)?;

    Ok((StatusCode::CREATED, Json(inv)))
}

async fn mark_invoice_paid(
    State(state): State<ApiState>,
    Path(invoice_id): Path<String>,
) -> Result<Json<Invoice>, StatusCode> {
    let inv = sqlx::query_as::<_, Invoice>(
        "UPDATE invoices
         SET status = 'da_thanh_toan', paid_amount = total_amount
         WHERE id = $1 AND status <> 'da_thanh_toan'
         RETURNING id, room_id, tenant_id, period, electricity_kwh, water_m3, total_amount, paid_amount, status, due_date, created_at",
    )
    .bind(invoice_id)
    .fetch_one(&state.db)
    .await
    .map_err(|_| StatusCode::CONFLICT)?;

    Ok(Json(inv))
}

async fn list_tickets(
    State(state): State<ApiState>,
) -> Result<Json<Vec<MaintenanceTicket>>, StatusCode> {
    let tickets = sqlx::query_as::<_, MaintenanceTicket>(
        "SELECT id, room_id, title, priority, status, assigned_to, created_at
         FROM maintenance_tickets ORDER BY created_at DESC",
    )
    .fetch_all(&state.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok(Json(tickets))
}

async fn create_ticket(
    State(state): State<ApiState>,
    Json(payload): Json<CreateTicketPayload>,
) -> Result<(StatusCode, Json<MaintenanceTicket>), StatusCode> {
    let id = format!("mt-{}", Uuid::new_v4().simple());
    let ticket = sqlx::query_as::<_, MaintenanceTicket>(
        "INSERT INTO maintenance_tickets (id, room_id, title, priority, status, assigned_to)
         VALUES ($1, $2, $3, $4, 'moi', $5)
         RETURNING id, room_id, title, priority, status, assigned_to, created_at",
    )
    .bind(id)
    .bind(payload.room_id)
    .bind(payload.title)
    .bind(payload.priority)
    .bind(payload.assigned_to)
    .fetch_one(&state.db)
    .await
    .map_err(|_| StatusCode::BAD_REQUEST)?;

    Ok((StatusCode::CREATED, Json(ticket)))
}

async fn list_backups(
    State(state): State<ApiState>,
) -> Result<Json<Vec<BackupAuditRecord>>, StatusCode> {
    let logs = sqlx::query_as::<_, BackupAuditRecord>(
        "SELECT id, trigger_source, wal_lsn, checksum_sha256, size_bytes, status, created_at
         FROM backup_audit_log ORDER BY created_at DESC LIMIT 50",
    )
    .fetch_all(&state.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok(Json(logs))
}

async fn trigger_realtime_backup(
    State(state): State<ApiState>,
) -> Result<(StatusCode, Json<serde_json::Value>), StatusCode> {
    let lsn: String = sqlx::query_scalar("SELECT pg_current_wal_lsn()::text")
        .fetch_one(&state.db)
        .await
        .unwrap_or_else(|_| "0/0".to_string());

    sqlx::query("SELECT pg_notify('cpm_realtime_changes', $1)")
        .bind(format!("manual_backup_request:{lsn}"))
        .execute(&state.db)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok((
        StatusCode::ACCEPTED,
        Json(serde_json::json!({
            "triggered": true,
            "wal_lsn": lsn,
            "channel": "cpm_realtime_changes"
        })),
    ))
}
