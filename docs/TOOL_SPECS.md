# Spesifikasi Tool

Semua tool berada di `backend/src/ai/tools.js` dan dipanggil melalui
`executeTool(name, args, ctx)`. Setiap eksekusi dicatat ke tabel `tool_calls`.

## House Planning Agent

| Tool | Input | Output inti |
| --- | --- | --- |
| `calculateArea` | `length`, `width` | `area`, `perimeter`, `unit` |
| `checkZoningRules` | `land_area`, `footprint_area`, `floors`, `location` | `kdb`, `klb`, `kdh`, `checks`, `feasibility_score`, `status`, `recommendations` |
| `generateLayout` | `land_area`, `floors`, `bedrooms`, `bathrooms`, `style` | 3 alternatif: `zones[]`, `coverage`, `building_area`, `pros`, `cons`, `recommended_id` |
| `optimizeSpace` | `layout` | `suggestions[]`, `efficiency_gain_pct` |

Asumsi zonasi: KDB maksimum 60%, KLB maksimum 1,2, KDH minimum 20%, setback
depan 3 m, samping 1,5 m, belakang 2 m.

## Cost Estimation Agent

| Tool | Input | Output inti |
| --- | --- | --- |
| `calculateMaterialQuantity` | `building_area`, `quality` | `items[]` (material, unit, kategori, kuantitas), `wall_area_m2`, `roof_area_m2` |
| `lookupMaterialPrice` | `material`, `location`, `quantity` | `unit_price`, `unit`, `total`, `source` |
| `estimateLaborCost` | `building_area`, `work_type`, `location`, `complexity` | `person_days`, `daily_wage`, `total` |
| `applyInflation` | `base_price`, `months_ahead`, `annual_rate` | `projected_price`, `increase` |

Koefisien material per m² dan tarif upah per jenis pekerjaan tersimpan sebagai
konstanta (`MATERIAL_COEFFICIENTS`, `LABOR_RATES`) sehingga mudah dikalibrasi.
Kontingensi RAB 8%, MEP Rp350.000/m².

## Budget Optimization Agent

| Tool | Input | Output inti |
| --- | --- | --- |
| `compareSupplierPrices` | `material`, `location` | `suppliers[]`, `cheapest`, `max_savings_per_unit` |
| `identifyCostSavings` | `rab` | `potential_savings`, `savings_pct`, `suggestions[]` |
| `calculateROI` | `investment`, `expected_savings`, `annual_savings` | `roi_percent`, `payback_months`, `verdict` |

## Quality Assurance Agent

| Tool | Input | Output inti |
| --- | --- | --- |
| `validateSpecifications` | `building_area`, `land_area`, `bedrooms`, `bathrooms`, `floors`, `ceiling_height_m`, `ventilation_ratio` | `issues[]`, `quality_score` |
| `checkCompliance` | `land_area`, `building_area`, `floors`, `location`, `issues` | `checks[]`, `compliance_status` |
| `generateInspectionReport` | `findings`, `project_name` | `report_id`, `status`, `conclusion` |
| `riskAssessment` | `location`, `floors`, `budget_ratio` | `risks[]`, `overall_level` |

Temuan dengan `severity: critical` otomatis memicu approval manusia.

## Menambah tool baru

1. Tambahkan fungsi handler di `tools.js`.
2. Daftarkan di objek `TOOLS` dengan `description` + JSON Schema `parameters`.
3. Tambahkan nama tool ke `agent.tools` di `agents.js`.
4. Bila perlu, panggil dari fallback deterministik agen terkait.
