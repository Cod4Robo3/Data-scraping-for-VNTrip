# Changelog

Tất cả các thay đổi đáng chú ý của dự án **VietNamTrip — Data Scraping Bot** được ghi nhận tại đây.

## [2.0.0] - 2026-12-07

### Nổi bật
- Hoàn thiện phiên bản chính thức **v2.0.0** phục vụ dữ liệu du lịch **34 tỉnh/thành phố Việt Nam** và đóng băng kho lưu trữ ở chế độ chỉ xem (*Archived / Read-Only*).

### Thêm mới
- Kiến trúc pipeline đa nguồn mở không cần headless browser (`run.js`, `sources/`, `pipeline/`):
  - `sources/nominatim.js`: thu thập POI thật từ OpenStreetMap Nominatim theo `viewbox` 34 tỉnh.
  - `sources/wikidata.js`: bổ sung địa danh nổi bật & tính chỉ số `popularity` từ Wikidata SPARQL / Wikipedia tiếng Việt.
  - `sources/overpass.js`: bổ sung có mục tiêu cho các nhóm POI còn thiếu.
  - `sources/osrm.js`: tính toán ma trận cạnh di chuyển đường bộ bằng OSRM Table API và ước lượng riêng cho các tuyến đảo (Cô Tô, Phú Quốc, Côn Đảo, Lý Sơn, Cát Bà).
  - `sources/openmeteo.js`: thu thập khí hậu & mùa vụ 12 tháng cho 34 tỉnh qua Open-Meteo Archive API.
  - `sources/geo.js` & `sources/seed-loader.js`: xử lý `bbox`, `point-in-polygon`, khoảng cách Haversine và nạp dữ liệu hạt nhân từ `seed/`.
- Bộ pipeline xử lý & kiểm định (`pipeline/enricher.js`, `pipeline/deduplicator.js`, `pipeline/validator.js`):
  - Chuẩn hóa 8 loại POI (`attraction`, `experience`, `restaurant`, `lodging`, `hospital`, `pharmacy`, `shop`, `transport_hub`).
  - Lọc tên nhiễu, chuẩn hóa giờ mở cửa, gắn tag khớp `seed/score.json`, khử trùng trong bán kính `110m`.
- Bộ dữ liệu đầu ra đã kiểm định tại `output/final/`:
  - `pois.json`: **982 POIs** (25–34 POI/tỉnh, phủ đủ 34 tỉnh).
  - `edges.json`: **13.842 cạnh** di chuyển nội tỉnh.
  - `context.json`: **408 bản ghi** thời tiết & mùa vụ (`34 × 12`).
  - `report.json`: `ok: true`, `0` errors, `6` warnings nhẹ.
- Bộ tài liệu vận hành & bàn giao đầy đủ: `README.md`, `HUONG_DAN_CHAY_BOT.md`, `HUONG_DAN_COPY_DATA.md`, `CHANGELOG.md`.

### Thay đổi
- Cập nhật `package.json` lên `2.0.0` với đầy đủ npm scripts (`start`, `scrape:pois`, `scrape:edges`, `scrape:context`, `validate`, `all`).
- Cập nhật `.gitignore` loại trừ `node_modules/`, `logs/`, `output/provinces/`, `output/*.poi.json`, `.env`.

---

## [1.0.0] - 2026-11-19

### Thêm mới
- Phiên bản khởi tạo (`scraper.js`, `maps-scraper.js`, `merger.js`, `validator.js`) sử dụng Playwright để cào dữ liệu thử nghiệm từ Google Maps cho VietNamTrip.
