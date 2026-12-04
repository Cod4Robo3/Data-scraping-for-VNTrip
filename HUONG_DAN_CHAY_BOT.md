# Hướng dẫn Chạy Bot Cào Data VietNamTrip (v2 — 34 Tỉnh)

Bot v2 trong repo này sử dụng **4 nguồn dữ liệu mở miễn phí** thay cho việc cào DOM Google Maps bằng Playwright (vốn hay bị chặn/đổi selector):
1. **OpenStreetMap Nominatim** (`extratags=1`, `namedetails=1`): tìm POI thật theo `viewbox` từng tỉnh cho đủ 8 loại (`attraction`, `experience`, `restaurant`, `lodging`, `hospital`, `pharmacy`, `shop`, `transport_hub`).
2. **Wikidata SPARQL & Wikipedia tiếng Việt**: bổ sung địa danh nổi tiếng và tính chỉ số `popularity` (`0..1`) theo số lượng sitelink.
3. **OpenStreetMap Overpass** (`overpass.js`): chỉ gọi bổ sung có mục tiêu nếu tỉnh nào bị thiếu loại POI sau khi quét Nominatim + Wikidata.
4. **OSRM Table API** (`osrm.js`) + **Open-Meteo Archive API** (`openmeteo.js`): tính thời gian/khoảng cách đường bộ thực tế cho `edges.json` và khí hậu 12 tháng cho `context.json`.

> **Lưu ý:** Bộ script cũ (`scraper.js`, `maps-scraper.js`, `merger.js`, `validator.js`) vẫn được giữ lại làm tham khảo, nhưng toàn bộ quy trình mới chạy qua **`run.js`**.

---

## 1. Yêu cầu môi trường

- **Node.js >= 20** (đã test tốt trên Node v24).
- Không cần cài Playwright/Chromium hay API key trả phí (dùng `fetch` tích hợp sẵn của Node).
- Kết nối Internet ổn định (tốc độ bị giới hạn lịch sự theo policy của Nominatim: ~1 request/giây).

---

## 2. Cấu trúc thư mục quan trọng

```text
CàoData DSA Data VietNamTrip/
├── config.js               # Cấu hình endpoint, định mức 25-38 POI/tỉnh, hub tọa độ 34 tỉnh
├── run.js                  # File chạy chính (CLI)
├── utils.js                # Helper retry fetch, chuẩn hóa chuỗi, snake_case ID
├── seed/                   # Dữ liệu gốc tách biệt hoàn toàn với repo chính
│   ├── provinces.json      # Danh sách 34 tỉnh + bbox + center
│   ├── boundaries.geojson  # Ranh giới đa giác 34 tỉnh (lọc point-in-polygon)
│   ├── pois.seed.json      # 75 POI hạt nhân ban đầu
│   ├── edges.seed.json     # Cạnh di chuyển hạt nhân (bao gồm đảo Cô Tô)
│   ├── context.seed.json   # Ngữ cảnh 7 tỉnh demo ban đầu
│   └── score.json          # Bộ tag chuẩn khớp hệ thống chấm điểm
├── sources/
│   ├── geo.js              # Kiểm tra bbox, point-in-polygon, Haversine
│   ├── seed-loader.js      # Nạp dữ liệu trong seed/
│   ├── nominatim.js        # Nguồn OSM Nominatim
│   ├── wikidata.js         # Nguồn Wikidata & Wikipedia GeoSearch có lọc nhiễu
│   ├── overpass.js         # Nguồn Overpass bổ sung khi thiếu loại POI
│   ├── osrm.js             # Tính cạnh di chuyển OSRM + xử lý tuyến đảo
│   └── openmeteo.js        # Tính thời tiết & mùa vụ 12 tháng
├── pipeline/
│   ├── enricher.js         # Phân loại 8 type, parse opening_hours, gắn tag & phân tầng giá
│   ├── deduplicator.js     # Lọc trùng tên & trùng tọa độ <= 110m, cấp ID duy nhất
│   └── validator.js        # Kiểm định schema + chất lượng từng tỉnh
└── output/
    ├── provinces/<id>.json # Cache từng tỉnh (hỗ trợ --resume)
    └── final/              # Thư mục đích chứa pois.json, edges.json, context.json, report.json
```

---

## 3. Các lệnh chạy bot

Mở terminal tại thư mục `C:\Users\User\Documents\CàoData DSA Data VietNamTrip`:

### Chạy toàn bộ từ đầu cho cả 34 tỉnh (POI → Edges → Context → Validate)
```bash
node run.js --step=all
# hoặc: npm start
```
> Thời gian chạy đầy đủ cả 34 tỉnh khoảng **20–25 phút** do phải tuân thủ giới hạn 1 giây/request của Nominatim.

### Chạy tiếp tục nếu bị ngắt giữa chừng (`--resume`)
Các tỉnh đã cào đủ (>= 25 POI) được lưu tại `output/provinces/<province_id>.json`. Nếu bị mất mạng, chạy lại lệnh sau để bỏ qua các tỉnh đã xong:
```bash
node run.js --step=all --resume
```

### Chạy riêng cho 1 hoặc vài tỉnh cụ thể
Hữu ích khi bạn muốn làm mới riêng một vài tỉnh mà không cần đợi cả nước (lưu ý bot vẫn tự động gộp lại với các tỉnh khác trong `output/provinces/` để xuất `output/final/pois.json` đầy đủ):
```bash
# 1 tỉnh
node run.js --step=pois --province=ha_noi

# Nhiều tỉnh cách nhau bởi dấu phẩy
node run.js --step=pois --province=lai_chau,thai_nguyen,dong_nai
```

### Chạy từng bước riêng lẻ
```bash
# Chỉ tính lại edges.json (rất nhanh, ~30 giây cho cả 34 tỉnh)
node run.js --step=edges

# Chỉ tính lại context.json (Open-Meteo, ~20 giây cho cả 34 tỉnh)
node run.js --step=context

# Chỉ kiểm định lại dữ liệu trong output/final/ và xuất report.json
node run.js --step=validate
```

*(Mẹo: mỗi khi bạn chỉnh sửa `pois.json` hoặc cào lại một tỉnh nào đó, nhớ chạy thêm `--step=edges` và `--step=validate` để cập nhật lại các cạnh di chuyển và báo cáo).*

---

## 4. Tùy chỉnh cấu hình trong `config.js`

- **Số lượng POI mỗi tỉnh** (`PROVINCE_TARGETS`): mặc định `min_total: 25`, `max_total: 38`, phân bổ theo từng loại (`attraction: 13`, `experience: 3`, `restaurant: 6`, `lodging: 4`, `hospital: 2`, `pharmacy: 2`, `shop: 2`, `transport_hub: 2`).
- **Giá tối thiểu & đơn giá di chuyển** (`PRICING`): `min_price_vnd: 10000`, `transport_vnd_per_km: 12000`.
- **Khoảng cách chống trùng** (`DEDUP.min_distance_meters`): `110` mét (cao hơn ngưỡng 100m của `dataValidator.js` để không bao giờ bị báo `DUPLICATE_POI`).
- **Hub tọa độ** (`PROVINCE_HUBS`): liệt kê các đô thị/điểm du lịch trọng điểm của các tỉnh sáp nhập (ví dụ `lam_dong` có cả Đà Lạt, Phan Thiết, Mũi Né, Gia Nghĩa; `an_giang` có cả Long Xuyên, Châu Đốc, Phú Quốc, Rạch Giá...).

---

## 5. Các lưu ý quan trọng khi vận hành & sửa lỗi

1. **Không giảm độ trễ Nominatim xuống dưới 1 giây**: Nominatim public API (`nominatim.openstreetmap.org`) có quy định tối đa 1 request/giây. Nếu giảm `sleep(1050)` trong `sources/nominatim.js`, IP của bạn có thể bị khóa tạm thời (429/403).
2. **Overpass public thường bị quá tải (502/504)**: Do đó bot thiết kế Overpass chỉ làm bước dự phòng nhẹ khi thiếu loại POI; nếu log báo `Overpass gap-fill skipped... 504` thì bot vẫn tự bỏ qua an toàn và tiếp tục với dữ liệu Nominatim + Wikidata.
3. **Tuyến đảo (Cô Tô, Phú Quốc, Côn Đảo, Lý Sơn, Cát Bà)**: OSRM chỉ định tuyến đường bộ. Với các cặp nối giữa đất liền và đảo, `sources/osrm.js` tự động nhận diện từ khóa đảo và chuyển sang công thức tàu cao tốc/phà (`~28 km/h + 25 phút` lên xuống tàu) thay vì để OSRM bắt điểm sai vào đất liền.
4. **Lọc nhiễu tên địa điểm**: Trong `nominatim.js`, `wikidata.js` và `enricher.js` đều có regex lọc bỏ tên hành chính (`(xã)`, `(phường)`, `(huyện)`, `UBND`), trường học, cây xăng, ATM, ghi chú khảo sát bản đồ (`Cột vt...`, `on small side street`) và tên tiếng Trung/Hàn/Thái lọt rìa biên giới. Nếu phát hiện tên rác mới, chỉ cần thêm từ khóa vào `NOISE_RE` trong `pipeline/enricher.js` và `JUNK_NAME_RE` trong `sources/nominatim.js`.
5. **Kiểm tra định kỳ `last_verified`**: Dự án quy định dữ liệu cũ quá 12 tháng sẽ bị cảnh báo `STALE`. Khi chạy lại bot ở năm sau, trường `last_verified` của các POI cào mới sẽ tự cập nhật theo ngày hiện tại (`YYYY-MM-DD`).
