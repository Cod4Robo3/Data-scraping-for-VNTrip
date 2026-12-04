# Hướng dẫn Copy Dữ liệu sang Dự án VietNamTrip

Tài liệu này hướng dẫn chi tiết cách đưa bộ dữ liệu **34 tỉnh** vừa cào xong ở thư mục `output/final/` sang repo dự án chính (**VietNamTrip**) một cách an toàn, kèm các bước kiểm tra lại.

---

## 1. Thư mục kết quả cần copy

Toàn bộ file đầu ra đã được gom gọn trong **1 thư mục duy nhất**:

```text
C:\Users\User\Documents\CàoData DSA Data VietNamTrip\output\final\
├── pois.json       (982 POI thuộc đủ 34 tỉnh, 25–34 POI/tỉnh)
├── edges.json      (13.842 cạnh di chuyển nội tỉnh đã tính km, minutes, cost_vnd)
├── context.json    (408 bản ghi khí hậu/mùa/rủi ro: 34 tỉnh × 12 tháng)
└── report.json     (Báo cáo thống kê & kiểm định — CHỈ ĐỂ XEM, không cần copy)
```

> **Lưu ý:** Chỉ copy **3 file dữ liệu** (`pois.json`, `edges.json`, `context.json`). Không copy `report.json` vào thư mục `data/` của dự án chính.

---

## 2. Cách copy sang dự án chính (`Completed-phase4`)

### Cách A: Copy thủ công bằng File Explorer
1. Mở thư mục nguồn:
   `C:\Users\User\Documents\CàoData DSA Data VietNamTrip\output\final`
2. Chọn 3 file: `pois.json`, `edges.json`, `context.json` → nhấn `Ctrl + C`.
3. Mở thư mục đích của dự án chính:
   `C:\Users\User\Documents\DSA vntrip prj\Completed-phase4\data`
4. Nhấn `Ctrl + V` → chọn **Replace the files in the destination** (Ghi đè).

*(Khuyên dùng: trước khi ghi đè, bạn có thể nén hoặc copy dự phòng thư mục `Completed-phase4\data` cũ ra chỗ khác để dễ rollback nếu cần).*

### Cách B: Copy nhanh bằng PowerShell
Mở PowerShell và chạy đúng các lệnh sau:

```powershell
$src = "C:\Users\User\Documents\CàoData DSA Data VietNamTrip\output\final"
$dst = "C:\Users\User\Documents\DSA vntrip prj\Completed-phase4\data"

Copy-Item "$src\pois.json"    "$dst\pois.json"    -Force
Copy-Item "$src\edges.json"   "$dst\edges.json"   -Force
Copy-Item "$src\context.json" "$dst\context.json" -Force
```

---

## 3. Các file KHÔNG cần đụng / giữ nguyên bên dự án chính

Trong thư mục `Completed-phase4\data\`, bạn **giữ nguyên** các file sau:
- `provinces.json` (bot đã dùng đúng danh sách 34 tỉnh và `bbox` từ file này)
- `boundaries.geojson`
- `questionnaire.json`

> **Mẹo mở khóa đủ 34 tỉnh trên giao diện Web/Demo:**  
> Hiện trong `Completed-phase4\data\provinces.json`, chỉ có 7 tỉnh đặt `"is_demo": true` (`lam_dong`, `thai_nguyen`, `bac_ninh`, `quang_ninh`, `ninh_binh`, `ho_chi_minh_city`, `can_tho`), 27 tỉnh còn lại đang để `"is_demo": false`.  
> Vì bây giờ cả **34 tỉnh** đều đã có 25–34 POI + 12 tháng `context.json` + `edges.json`, nếu bạn muốn cho phép lập lịch trình trên toàn bộ 34 tỉnh ở các màn hình chỉ lọc `is_demo === true`, bạn có thể bật `"is_demo": true` cho các tỉnh muốn dùng trong `provinces.json` (tùy chọn).

---

## 4. Kiểm tra bắt buộc sau khi copy

Mở terminal tại thư mục dự án chính `C:\Users\User\Documents\DSA vntrip prj\Completed-phase4` và chạy:

```bash
# 1. Kiểm tra tính hợp lệ dữ liệu ở chế độ strict (phải ra 0 lỗi, 0 cảnh báo)
node scripts/validate-data.js --strict

# 2. Chạy thử pipeline lập lịch trình End-to-End
node scripts/run-e2e.js
```

Kết quả chuẩn sau khi copy:
- `validate-data.js --strict`: **0 lỗi, 0 cảnh báo** (`Dữ liệu hợp lệ, không có cảnh báo.`).
- Pipeline 8 bước (`TripPlannerFacade`): **34/34 tỉnh** chạy thành công ở mức ngân sách 15.000.000 đ; **33/34 tỉnh** thành công ngay ở mức ngân sách 5.000.000 đ.

---

## 5. Các lưu ý về dữ liệu khi tích hợp

1. **75 POI hạt nhân cũ được giữ nguyên ID**: Toàn bộ `id` của 75 POI trong bản gốc của nhóm đã được giữ nguyên để không làm gãy `mustVisit`, `mustAvoid` hay các test hiện có. Các POI thiếu trường/sai kiểu (`visit_minutes` dạng số ở 6 quán Thái Nguyên/Bắc Ninh, thiếu `pet-friendly` / `allergy-safe:*` / `indoor`) đã được chuẩn hóa lại.
2. **Giá vé tối thiểu `10.000 đ`**: Vì `dataValidator.js` bên dự án chính ép `price_vnd > 0` (lỗi `BAD_PRICE` nếu để `0`), các điểm miễn phí (chùa, công viên, quảng trường...) được đặt mức tối thiểu `10000` (chi phí gửi xe/dịch vụ) giống quy ước của 75 POI hạt nhân.
3. **Các ngoại lệ nhỏ còn lại (không gây lỗi validator)**:
   - `thai_nguyen`, `lang_son`, `phu_tho` chưa có `pharmacy` có tên hợp lệ trên OSM (hiện `nearestPharmacy` sẽ trả `null` ở 3 tỉnh này nếu không tự thêm tay 1 nhà thuốc).
   - `lai_chau` chưa có `lodging` trả về từ Nominatim/OSM sau khi lọc nhiễu (khi chạy pipeline ở tỉnh này, `OrderStep` tự chọn khách sạn gần nhất hoặc bỏ qua lodging tùy dữ liệu; nếu cần đẹp hơn bạn có thể thêm tay 1–2 khách sạn ở TP. Lai Châu vào `pois.json`).
   - `ho_chi_minh_city` ở mức ngân sách **5.000.000 đ / 3 ngày / 2 người** vẫn báo `NO_FEASIBLE_SET` do giới hạn của code thuật toán bên dự án chính (`order.js` chọn khách sạn gần Quận 1 nhất là `hotel_majestic_saigon` giá `3.200.000 đ/đêm × 3 = 9.600.000 đ`, còn các khách sạn 420.000 đ đang nằm ở khu vực Vũng Tàu; đồng thời `validate.js` chưa có logic hạ cấp khách sạn rẻ hơn khi vượt ngân sách).
   - `edges.json` chỉ lưu cạnh **nội tỉnh** (13.842 cạnh) để giữ dung lượng nhẹ (~2 MB). Nếu người dùng chọn nhiều tỉnh trong 1 chuyến (Q3), `travelGraph.js` sẽ tự dùng công thức Haversine dự phòng cho chặng nối giữa hai tỉnh.
