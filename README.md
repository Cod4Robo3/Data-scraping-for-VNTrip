# VietNamTrip — Data Scraping Bot (34 Provinces)

Bot thu thập, làm giàu và kiểm định dữ liệu du lịch cho **34 tỉnh thành Việt Nam** phục vụ dự án **VietNamTrip (DSA)**.

## Tài liệu hướng dẫn

- **[Hướng dẫn chạy Bot chi tiết](./HUONG_DAN_CHAY_BOT.md)**: giải thích cấu trúc mã nguồn, các nguồn dữ liệu (`Nominatim`, `Wikidata/Wikipedia`, `Overpass`, `OSRM`, `Open-Meteo`), các lệnh CLI và lưu ý vận hành.
- **[Hướng dẫn copy Data sang dự án chính](./HUONG_DAN_COPY_DATA.md)**: hướng dẫn copy các file kết quả trong `output/final/` sang repo dự án chính và kiểm tra lại dữ liệu.

## Chạy nhanh

```bash
# Chạy toàn bộ pipeline (POIs -> Edges -> Context -> Validate) cho 34 tỉnh
node run.js --step=all

# Kiểm định dữ liệu đầu ra
node run.js --step=validate
```

## Kết quả đầu ra (`output/final/`)

- `pois.json`: **982 POIs** phủ đủ 34 tỉnh (25–34 POI/tỉnh).
- `edges.json`: **13.842 cạnh** di chuyển nội tỉnh (OSRM + tuyến đảo).
- `context.json`: **408 bản ghi** thời tiết & mùa vụ (`34 tỉnh × 12 tháng`).
- `report.json`: báo cáo thống kê và kiểm định chất lượng dữ liệu.
