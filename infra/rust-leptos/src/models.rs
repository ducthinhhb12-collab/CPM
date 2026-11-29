use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ssr", derive(sqlx::FromRow))]
pub struct Room {
    pub id: String,
    pub building_id: String,
    pub floor: i32,
    pub room_number: String,
    pub name: String,
    pub r#type: String,
    pub area: f64,
    pub monthly_rent: i64,
    pub status: String,
    pub pin_x: f64,
    pub pin_y: f64,
    pub pin_z: f64,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ssr", derive(sqlx::FromRow))]
pub struct Tenant {
    pub id: String,
    pub room_id: Option<String>,
    pub full_name: String,
    pub phone: String,
    pub email: Option<String>,
    pub cccd: Option<String>,
    pub status: String,
    pub move_in_date: NaiveDate,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ssr", derive(sqlx::FromRow))]
pub struct Invoice {
    pub id: String,
    pub room_id: String,
    pub tenant_id: Option<String>,
    pub period: String,
    pub electricity_kwh: i32,
    pub water_m3: i32,
    pub total_amount: i64,
    pub paid_amount: i64,
    pub status: String,
    pub due_date: NaiveDate,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ssr", derive(sqlx::FromRow))]
pub struct MaintenanceTicket {
    pub id: String,
    pub room_id: String,
    pub title: String,
    pub priority: String,
    pub status: String,
    pub assigned_to: String,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ssr", derive(sqlx::FromRow))]
pub struct BackupAuditRecord {
    pub id: String,
    pub trigger_source: String,
    pub wal_lsn: String,
    pub checksum_sha256: String,
    pub size_bytes: i64,
    pub status: String,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Deserialize)]
pub struct CreateRoomPayload {
    pub building_id: String,
    pub floor: i32,
    pub room_number: String,
    pub name: String,
    pub r#type: String,
    pub area: f64,
    pub monthly_rent: i64,
}

#[derive(Debug, Deserialize)]
pub struct UpdatePinPayload {
    pub pin_x: f64,
    pub pin_y: f64,
    pub pin_z: f64,
}

#[derive(Debug, Deserialize)]
pub struct UpdateStatusPayload {
    pub status: String,
}

#[derive(Debug, Deserialize)]
pub struct CreateInvoicePayload {
    pub room_id: String,
    pub tenant_id: Option<String>,
    pub period: String,
    pub monthly_rent: i64,
    pub electricity_kwh: i32,
    pub water_m3: i32,
    pub service_fees: i64,
    pub late_fee: i64,
    pub due_date: NaiveDate,
}

#[derive(Debug, Deserialize)]
pub struct CreateTicketPayload {
    pub room_id: String,
    pub title: String,
    pub priority: String,
    pub assigned_to: String,
}

/// Pure 3-tier Vietnam residential electricity calculation (VND).
/// Tier 1 (0..=50 kWh): 2,500 VND | Tier 2 (51..=100 kWh): 3,000 VND | Tier 3 (>100 kWh): 3,500 VND
pub fn calculate_tiered_electricity(kwh: i32) -> i64 {
    let usage = kwh.max(0) as i64;
    let tier1 = usage.min(50);
    let tier2 = (usage - 50).clamp(0, 50);
    let tier3 = (usage - 100).max(0);
    tier1 * 2_500 + tier2 * 3_000 + tier3 * 3_500
}

/// Pure composite invoice total calculation (VND).
pub fn calculate_invoice_total(
    monthly_rent: i64,
    electricity_kwh: i32,
    water_m3: i32,
    service_fees: i64,
    late_fee: i64,
) -> i64 {
    let elec_cost = calculate_tiered_electricity(electricity_kwh);
    let water_cost = (water_m3.max(0) as i64) * 18_000;
    monthly_rent.max(0) + elec_cost + water_cost + service_fees.max(0) + late_fee.max(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_tiered_electricity_brackets() {
        assert_eq!(calculate_tiered_electricity(0), 0);
        assert_eq!(calculate_tiered_electricity(-15), 0);
        assert_eq!(calculate_tiered_electricity(50), 125_000);
        assert_eq!(calculate_tiered_electricity(100), 275_000);
        assert_eq!(calculate_tiered_electricity(140), 415_000);
    }

    #[test]
    fn test_composite_invoice_total() {
        let total = calculate_invoice_total(5_800_000, 120, 8, 330_000, 0);
        // 5,800,000 + (125,000 + 150,000 + 70,000) + 144,000 + 330,000 = 6,619,000
        assert_eq!(total, 6_619_000);
    }
}
