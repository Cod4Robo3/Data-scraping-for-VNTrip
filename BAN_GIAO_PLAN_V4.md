# Bàn giao nhanh — Plan v4 (34 Tỉnh VietNamTrip) — ĐÃ XONG ~90%!

> **Thời điểm đóng gói**: `2026-12-22 22:18 +07:00`
> **Lý do dừng**: Hết quota/token; toàn bộ phần nặng nhất (đồng bộ Git, nâng cấp Bot v4, biên tập & xác minh 34/34 tỉnh, thí điểm Đà Nẵng `ĐẠT HẾT`) **đều đã hoàn tất 100%**. Chỉ còn **Bước 6 (gộp cuối + nạp nốt cache OSRM & Wiki + chạy cổng kiểm định + mở PR)**.

---

## 1. Trạng thái hiện tại của 2 Repo

### A. Repo chính: `C:\Users\User\Documents\DSA vntrip prj\VietNamTrip-main-2026-12-22`
- **Nhánh**: `feat/data-34-provinces-v2` (tách từ `origin/main` @ `01e8355`, đã có PR #53 `budgetPlan.js` + `health` và PR #54 `tests/fixtures/frozen.js`).
- **`npm ci` & test nền**: Đã xong (`30 passed / 434 passed`).
- **`git status --short`**: **CHỈ có 2 file thay đổi** (`M data/pois.json`, `M data/edges.json`) — hiện đang chứa bản thí điểm **`da_nang`** đã **ĐẠT HẾT** (`kiem-tra-data.mjs --tinh=da_nang`: 0 lỗi, 0 cảnh báo; `validate:data:strict`: 0/0; `npm run health`: 0 lịch hỏng, 228 lịch lành, Validate bỏ 7.9%, p95 129ms).

### B. Repo Bot: `C:\Users\User\Documents\CàoData DSA Data VietNamTrip`
- **Nhánh**: `feat/bot-v3-34-provinces` (đã nâng cấp toàn bộ lên **Bot v4** theo `happyNoelA/plan-cao-data-34-tinh-v4.md`).
- **Backup baseline gốc (`01e8355`)**: `output/backup_baseline_01e8355/{pois,edges}.json` và báo cáo mốc `output/baseline-v4.txt` (`903 POI`, `326 điểm chơi`, `216` ô thiếu sau khi dọn `don-dep.json`).
- **Cache đã có sẵn**:
  - `output/provinces/`: **34/34** file tỉnh.
  - `output/cache/osrm/`: **11/34** tỉnh đã có cache OSRM thật.
  - `output/cache/wiki-pageviews.json`: đã có một phần (đủ cho `da_nang`).
- **5 file curated v4 (ĐỦ 34/34 TỈNH, đã tự kiểm định `0` lỗi schema, `0` `allergy-safe:*` bịa, đủ 10 sở thích, `>= 1` lodging `<= 300k`)**:
  1. `seed/curated_v4_da_nang.json` (`28 KB`, 40 POI — **Bước 2 ĐÃ `ĐẠT HẾT`**)
  2. `seed/curated_v4_dot1.json` (`255 KB`, 314 POI — 10 tỉnh: `lai_chau`, `dong_nai`, `phu_tho`, `khanh_hoa`, `an_giang`, `quang_ngai`, `gia_lai`, `quang_tri`, `thanh_hoa`, `hung_yen`)
  3. `seed/curated_v4_dot2a.json` (`166 KB`, 213 POI — 7 tỉnh: `ha_noi`, `hue`, `quang_ninh`, `hai_phong`, `ninh_binh`, `nghe_an`, `ha_tinh`)
  4. `seed/curated_v4_dot2b.json` (`187 KB`, 246 POI — 8 tỉnh: `ho_chi_minh_city`, `lam_dong`, `lao_cai`, `can_tho`, `ca_mau`, `vinh_long`, `dong_thap`, `dak_lak`)
  5. `seed/curated_v4_dot3.json` (`156 KB`, 206 POI — 8 tỉnh: `tay_ninh`, `cao_bang`, `bac_ninh`, `tuyen_quang`, `son_la`, `thai_nguyen`, `dien_bien`, `lang_son`)
- **Log ước lượng theo đợt**: `output/uoc-luong_dot1.csv`, `output/uoc-luong_dot2a.csv`, `output/uoc-luong_dot2b.csv`, `output/uoc-luong_dot3.csv`, `output/canh-uoc-luong.csv`.

---

## 2. Việc còn lại DUY NHẤT để hoàn tất Plan v4 (~5–10 phút)

Mở **Windows PowerShell** và chạy lần lượt các bước sau:

### Bước A — Chạy nốt Wiki pageviews + Build & Merge cả 34 tỉnh + OSRM full matrix
*(Lưu ý: `dot2b` nhắc xóa `honey_bee_farm` ở `dong_thap` nếu còn sót; `dot1/2a/2b/3` chạy `--offline` trước đó nên cần bước online cho `wiki-popularity.js` cập nhật `popularity` theo `wiki_title` toàn quốc).*

```powershell
Set-Location "C:\Users\User\Documents\CàoData DSA Data VietNamTrip"

# 1. Build lại POIs với Wikimedia pageviews thật (KHÔNG gọi Nominatim/Overpass nếu dùng mode curated+base)
#    hoặc chạy từng bước theo run.js:
node run.js --step=pois --offline; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
#    (Nếu muốn điền nốt popularity cho các bài wiki_title mới từ dot1..3, chạy script gọi sources/wiki-popularity.js trước --step=merge)

# 2. Gộp 34 tỉnh vào output/final/pois.json
node run.js --step=merge; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# 3. Sinh ma trận cạnh OSRM đầy đủ cho 23 tỉnh chưa có trong output/cache/osrm/ (giãn >=5s/tỉnh, 11 tỉnh có sẵn sẽ đọc cache)
node run.js --step=edges; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# 4. Copy CHỈ 2 file sang repo VietNamTrip
$src = "C:\Users\User\Documents\CàoData DSA Data VietNamTrip\output\final"
$dst = "C:\Users\User\Documents\DSA vntrip prj\VietNamTrip-main-2026-12-22\data"
Copy-Item "$src\pois.json"  "$dst\pois.json"  -Force
Copy-Item "$src\edges.json" "$dst\edges.json" -Force
```

### Bước B — Chạy 6 Cổng kiểm định cuối của Plan v4
```powershell
Set-Location "C:\Users\User\Documents\DSA vntrip prj\VietNamTrip-main-2026-12-22"

npm run validate:data:strict; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
node "C:\Users\User\Documents\CàoData DSA Data VietNamTrip\happyNoelA\kiem-tra-data.mjs" . --chi-tiet
npm run health; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
npx vitest run --fileParallelism=false; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
npm run e2e; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
git status --short   # PHẢI chỉ hiện: M data/edges.json và M data/pois.json
```

**Đích cần đạt ở Cổng cuối (Plan v4 Mục 9):**
- `validate:data:strict`: `0 lỗi, 0 cảnh báo`.
- `kiem-tra-data.mjs .`: **`ĐẠT HẾT`** (lưu ý nếu có 1–2 cảnh báo `tỉnh > 1950` hoặc `honey_bee_farm` thì chỉnh nhẹ ở đúng tỉnh đó trong file `seed/curated_v4_*.json`).
- `npm run health`: `lịch hỏng 0`, `lịch lành >= 236`, `Validate bỏ <= 15%`.
- `npx vitest run --fileParallelism=false`: **`434 passed`**.
- `git status --short`: chỉ có `data/pois.json` và `data/edges.json`.

### Bước C — Báo cáo nộp kèm PR (Plan v4 Mục 9)
Gom các thông tin sau vào mô tả PR `feat/data-34-provinces-v2` → `main`:
1. Bảng `kiem-tra-data.mjs` trước (`output/baseline-v4.txt`) và sau.
2. Các ô còn thiếu (nếu có) và lý do.
3. Danh sách `hat-giong.txt` không xác minh/bỏ do quá xa hub (đã ghi sẵn trên board swarm ở các message `#17`, `#18`, `#19`, `#21`):
   - **Đợt 1 (`#17`)**: 8 hạt giống bỏ do >60 phút khỏi cụm khách sạn (`Đảo Cồn Cỏ`, `Vũng Chùa - Đảo Yến`, `Quần đảo Nam Du`, `Cột mốc ba biên Bờ Y`, `Căn cứ Tà Thiết`, `VQG Kon Ka Kinh`, `Bãi Đông Nghi Sơn`, `VQG Bến En`).
   - **Đợt 2A (`#18`)**: 3 hạt giống bỏ (`Bãi biển Trà Cổ`, `Bình Liêu`, `Đảo Cò Chi Lăng Nam`).
   - **Đợt 2B (`#19`)**: 7 hạt giống bỏ/hoãn (`Bãi Đầm Trầu Côn Đảo`, `Nhà tù Côn Đảo`, `Đảo Phú Quý`, `Hồ Tà Đùng`, `Du thuyền hồ Thác Bà`, `Suối nước nóng Trạm Tấu`, `Chợ nổi Ngã Năm`).
   - **Đợt 3 (`#21`)**: `72/72` hạt giống đã xác minh & đưa vào.
4. Số dòng trong `output/uoc-luong_dot*.csv` và `output/canh-uoc-luong.csv`.
5. 5 lịch mẫu (Đà Nẵng biển, Khánh Hoà nghỉ dưỡng, Lào Cai phiêu lưu, An Giang tâm linh, Hà Nội ẩm thực).

---

## 3. Lưu ý xử lý `kiem_lai` đã xác minh xong
- **Đợt 1**: Đổi tên `khach_san_hoang_gia_correct_location` (`hung_yen`) thành `Khách sạn Hoàng Gia Thái Bình`; giữ `thac_rang`, `yen_phu_park`, `nha_truyen_thong_huyen_quang_xuong`; gắn tag `cafe` cho `tom_coffee`.
- **Đợt 2A**: Giữ `khu_trung_bay_may_bay` (đã gỡ tag `beach`), `dinh_an_ha`, `ngoc_dich_lake`.
- **Đợt 2B**: Giữ `cong_vien_thuy_vy`, `thien_truong_bao_dien`, `hai_cay_long_nao_biet_dien_bao_dai`; **BỎ** `honey_bee_farm` (`dong_thap`).
- **Đợt 3**: Giữ cả 4 (`bac_ninh_museum`, `den_ba_chua_kho_hung_yen` đổi tên hiển thị `Đền Bà Chúa Kho`, `cang_bac_me`, `hang_phia_diem`).
