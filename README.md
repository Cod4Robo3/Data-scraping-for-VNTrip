# VietNamTrip — Data Scraping Bot (v2.0.0 · 34 Provinces)

> **Trạng thái kho lưu trữ:** Phiên bản hoàn thiện **v2.0.0** (đóng băng / chế độ chỉ xem — *Read-Only / Archived*). Toàn bộ bộ dữ liệu đã được tích hợp vào dự án chính **VietNamTrip (DSA)**.

Bot thu thập, làm giàu, khử trùng lặp và kiểm định dữ liệu du lịch cho **34 tỉnh/thành phố Việt Nam** (theo đơn vị hành chính sáp nhập mới), sử dụng các nguồn dữ liệu mở miễn phí và không phụ thuộc vào trình duyệt headless.

---

## Thông tin phiên bản `v2.0.0`

| Hạng mục | Chi tiết |
| :--- | :--- |
| **Phiên bản** | `v2.0.0` |
| **Ngày phát hành** | `2026-12-07` |
| **Phạm vi dữ liệu** | **34 tỉnh/thành phố** Việt Nam |
| **Môi trường chạy** | Node.js `>= 20` (ESM, dùng `fetch` tích hợp sẵn, không cần API key trả phí) |
| **Trạng thái kiểm định** | `ok: true` — **0 lỗi (`errorsCount: 0`)**, **6 cảnh báo nhẹ (`warningsCount: 6`)** |
| **Dữ liệu đầu ra** | **982 POIs** · **13.842 cạnh di chuyển** · **408 bản ghi thời tiết & mùa vụ** |

### Thay đổi chính so với `v1.0.0`
- **Chuyển đổi hoàn toàn sang kiến trúc đa nguồn mở (`run.js`)**: thay thế bộ cào Google Maps bằng Playwright (`v1.0.0`) bằng pipeline thuần Node.js gồm **OpenStreetMap Nominatim**, **Wikidata SPARQL / Wikipedia tiếng Việt**, **OpenStreetMap Overpass** (gap-fill), **OSRM Table API** và **Open-Meteo Archive API**.
- **Mở rộng lên đủ 34 tỉnh/thành phố**: bổ sung bộ `seed/` độc lập (`provinces.json`, `boundaries.geojson`, `pois.seed.json`, `edges.seed.json`, `context.seed.json`, `score.json`) và hỗ trợ lọc tọa độ theo đa giác ranh giới (`point-in-polygon`).
- **Tối ưu chất lượng & khử trùng lặp**: chuẩn hóa đủ 8 loại POI (`attraction`, `experience`, `restaurant`, `lodging`, `hospital`, `pharmacy`, `shop`, `transport_hub`), gắn tag tương thích hệ thống chấm điểm, lọc tên rác/ngoại biên, khử trùng trong bán kính `110m`, và xử lý riêng tuyến tàu/phà ra đảo (Cô Tô, Phú Quốc, Côn Đảo, Lý Sơn, Cát Bà).
- **Hỗ trợ chạy linh hoạt & khôi phục**: hỗ trợ `--step=all|pois|edges|context|validate`, `--province=...`, và `--resume` từ cache `output/provinces/`.

Xem chi tiết lịch sử thay đổi tại [CHANGELOG.md](./CHANGELOG.md).

---

## Kiến trúc & Nguồn dữ liệu

1. **OpenStreetMap Nominatim (`sources/nominatim.js`)**: truy vấn POI thật theo `viewbox` từng tỉnh với `extratags=1`, `namedetails=1`, tuân thủ rate-limit (~1 req/giây).
2. **Wikidata SPARQL & Wikipedia tiếng Việt (`sources/wikidata.js`)**: bổ sung địa danh nổi bật và tính chỉ số `popularity` (`0..1`) dựa trên sitelink.
3. **OpenStreetMap Overpass (`sources/overpass.js`)**: gọi bổ sung có mục tiêu nếu tỉnh còn thiếu nhóm POI.
4. **OSRM Table API (`sources/osrm.js`)**: tính khoảng cách & thời gian đường bộ nội tỉnh, tự động chuyển sang công thức tàu cao tốc/phà cho tuyến đảo.
5. **Open-Meteo Archive API (`sources/openmeteo.js`)**: tổng hợp dữ liệu khí hậu, lượng mưa và mùa vụ 12 tháng cho từng tỉnh.
6. **Pipeline xử lý (`pipeline/`)**:
   - `enricher.js`: phân loại 8 loại POI, parse giờ mở cửa, gắn tag & phân tầng chi phí.
   - `deduplicator.js`: khử trùng theo tên và tọa độ (`<= 110m`), cấp mã định danh `snake_case` duy nhất.
   - `validator.js`: kiểm định schema, ranh giới tỉnh và độ phủ từng loại POI, xuất `output/final/report.json`.

> **Ghi chú:** Bộ script `v1.0.0` (`scraper.js`, `maps-scraper.js`, `merger.js`, `validator.js`) vẫn được giữ lại trong repo để tham khảo lịch sử.

---

## Kết quả đầu ra (`output/final/`)

| File | Dung lượng | Số lượng bản ghi | Mô tả |
| :--- | :---: | :---: | :--- |
| `output/final/pois.json` | ~740 KB | **982 POIs** | Phủ đủ 34 tỉnh (25–34 POI/tỉnh), chuẩn hóa đủ 8 nhóm địa điểm |
| `output/final/edges.json` | ~1.84 MB | **13.842 cạnh** | Ma trận di chuyển nội tỉnh (OSRM đường bộ + tuyến đảo) |
| `output/final/context.json` | ~85 KB | **408 bản ghi** | Thời tiết & mùa vụ (`34 tỉnh × 12 tháng`) |
| `output/final/report.json` | ~13 KB | **34 tỉnh** | Báo cáo kiểm định chi tiết (`ok: true`, `0` errors, `6` warnings) |

### Tóm tắt 6 cảnh báo nhẹ trong `report.json`
- `con_son_can_tho`: tọa độ cồn giữa sông Hậu nằm sát ngoài ranh giới đa giác đơn giản hóa của `can_tho`.
- `lai_chau`: thiếu nhóm `lodging` / `budgetLodging` từ nguồn OSM mở tại thời điểm quét.
- `thai_nguyen`, `lang_son`, `phu_tho`: thiếu nhóm `pharmacy` từ nguồn OSM mở tại thời điểm quét.

---

## Tài liệu hướng dẫn

- **[Hướng dẫn chạy Bot chi tiết](./HUONG_DAN_CHAY_BOT.md)**: giải thích cấu trúc mã nguồn, các nguồn dữ liệu, tùy chỉnh `config.js`, các lệnh CLI và lưu ý vận hành.
- **[Hướng dẫn copy Data sang dự án chính](./HUONG_DAN_COPY_DATA.md)**: hướng dẫn tích hợp bộ file trong `output/final/` sang repo `VietNamTrip` và chạy kiểm định.
- **[Lịch sử phiên bản (CHANGELOG)](./CHANGELOG.md)**: chi tiết các thay đổi qua từng phiên bản.

## Lệnh chạy nhanh

```bash
# Chạy toàn bộ pipeline (POIs -> Edges -> Context -> Validate) cho 34 tỉnh
node run.js --step=all

# Tiếp tục nếu bị gián đoạn
node run.js --step=all --resume

# Chạy riêng lẻ từng bước
node run.js --step=pois --province=ha_noi
node run.js --step=edges
node run.js --step=context
node run.js --step=validate
```
