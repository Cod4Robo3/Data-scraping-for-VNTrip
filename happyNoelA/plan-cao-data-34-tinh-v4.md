# Kế hoạch cào dữ liệu 34 tỉnh VietNamTrip, bản v4

Dành cho agent của member A. Thay cho bản v3.2 (22/12/2026). Chỗ nào hai bản khác nhau thì theo bản này; mục 10 liệt kê những gì đã đổi và lý do.

**Mục tiêu:** người dùng chọn sở thích nào thì lịch trình phải có điểm đúng sở thích đó. Hôm nay chưa được: chọn "Biển" ở Khánh Hoà, hệ thống trả về `Showroom`, hai cái chợ và hai bảo tàng.

**Sản phẩm:** hai file `data/pois.json` và `data/edges.json` trong repo VietNamTrip. Không đụng file nào khác của repo.

**Đi kèm bản này:**

| File | Dùng để |
|---|---|
| `kiem-tra-data.mjs` | Chấm điểm dữ liệu. Đây là định nghĩa "xong" |
| `don-dep.json` | Danh sách id phải bỏ, gộp, đổi loại, kiểm lại |
| `hat-giong.txt` | Hơn 400 tên điểm gợi ý theo tỉnh, sở thích, cụm |
| `dong-bang-data-test.patch` | Việc của D, xem mục 1 |

## 1. Điều kiện trước khi bắt đầu

Mọi con số trong bản này đo trên `main` tại `75593d0` cộng bản vá `sua-pipeline-8-buoc.patch` (bản sửa tám bước ngày 22/12). Agent kiểm tra ba điều dưới đây. Thiếu điều nào thì dừng và báo A, không tự vá.

1. `src/VietNamTrip.Core/budgetPlan.js` có tồn tại và `package.json` có lệnh `health`. Nghĩa là bản sửa tám bước đã vào `main`.
2. `tests/fixtures/frozen.js` có tồn tại. Nghĩa là D đã áp `dong-bang-data-test.patch`.
3. `npx vitest run` ra `434 passed` trước khi đổi dữ liệu.

**Vì sao cần điều 2.** Bản v3.2 vừa cấm đụng `tests/` vừa đòi toàn bộ test xanh. Hai điều đó không thể cùng đúng. Thử với một bộ dữ liệu giả lập đủ định mức thì 14 test gãy, vì chúng kiểm con số cụ thể trên dữ liệu cũ (ví dụ "TP.HCM với số tiền này phải bị nới lỏng"). Bản vá cho các test đó đọc một bản chụp dữ liệu 22/12, và tăng giờ chờ của một test từ 5 lên 30 giây. Sau khi vá, dữ liệu cũ và dữ liệu giả lập đều `434 passed`.

**Git do A gõ tay.** Agent không chạy lệnh git nào làm thay đổi repo.

```bash
git checkout main && git pull --ff-only
git checkout -b feat/data-34-provinces-v2
npm ci
```

## 2. Tám bước dùng dữ liệu ra sao

Phần này quyết định cách điền từng field. Đọc trước khi viết bot.

- **Select chỉ chọn `attraction` và `experience`.** Quán ăn, khách sạn, cửa hàng được gắn vào sau. Thêm 100 quán ăn không làm lịch phong phú hơn.
- **Sở thích khớp qua `tags`**, theo bảng `interestTags` trong `config/score.json`. Bãi biển không có tag `beach` thì với thuật toán nó không phải biển.
- **Hai điểm cùng `type` có tập tag giống nhau từ 60% (Jaccard) bị coi là một kiểu.** Mỗi kiểu được tối đa `số ngày` điểm. Đo trên Đà Nẵng, chuyến 3 ngày, sở thích biển: thêm 8 bãi biển có tag y hệt nhau thì lịch chỉ có 3; thêm 8 bãi có tag khác nhau đúng thực tế thì có 8.
- **Knapsack có hai chiều: giờ và tiền.** `price_vnd` nhân với số người. Giá bịa ra sẽ đẩy điểm thật khỏi lịch.
- **Mỗi điểm chiếm ít nhất một "suất" thời gian.** Khai `visit_minutes.short` thấp hơn 65 phút (thong thả), 63 (cân bằng) hay 53 (dày đặc) không giúp chọn thêm điểm. Khai thấp chỉ làm giờ trong lịch sai.
- **Điểm quá xa bị loại.** Nếu 2 lần thời gian tới chỗ ngủ gần nhất vượt trần đi đường trong ngày (120, 180 hoặc 240 phút tuỳ nhịp độ) thì điểm không bao giờ được chọn. Cụm du lịch không có chỗ ngủ thì coi như không tồn tại.
- **Thiếu quán hoặc thiếu phòng là từ chối cả chuyến** (`MEAL_MISSING`, `NIGHT_WITHOUT_LODGING`). Lai Châu đang có 0 chỗ ngủ nên mọi chuyến qua đêm đều bị từ chối.
- **Ngày bắt đầu lúc 8 giờ, muộn nhất 11 giờ.** Điểm chỉ mở từ 17 giờ gần như không xếp được: thử thêm 5 điểm mở 17:00-23:00 ở Đà Nẵng, không điểm nào vào lịch. Đây là giới hạn của code, không sửa bằng cách khai giờ giả.

## 3. Hiện trạng và đích

Chạy `node kiem-tra-data.mjs <repo>` để có bảng này. Mỗi dòng là chuyến 3 ngày, 2 người, 15 triệu, chạy qua đủ tám bước.

| Sở thích | Điểm chơi đang có (cả nước) | Tỉ lệ điểm đúng ý trong lịch | Lịch không có điểm nào đúng ý | Định mức mỗi tỉnh |
|---|---|---|---|---|
| nature | 94 | 26% | 3/33 | 5 (đồng bằng và Hà Nội: 3) |
| culture | 322 | 83% | 0/33 | 5 |
| food | 101 | 30% | 0/33 | 4 |
| beach | 6 | 1% | 20/21 | 4 ở 15 tỉnh biển chính, 1 ở 6 tỉnh biển phụ, 0 ở 13 tỉnh không biển |
| adventure | 28 | 7% | 19/33 | 4 (đồng bằng và Hà Nội: 2) |
| spiritual | 53 | 15% | 6/33 | 3 |
| photography | 178 | 42% | 1/33 | 4 |
| wellness | 4 | 1% | 31/33 | 2 |
| nightlife | 8 | 5% | 7/11 | 1 ở 11 tỉnh trọng điểm |
| shopping | 99 | 29% | 0/33 | 3, trong đó tối đa 3 chợ |

Danh sách tỉnh của từng nhóm nằm ở đầu `kiem-tra-data.mjs`. Một điểm được tính cho nhiều sở thích nếu nó đúng là như vậy.

Những bệnh khác, cũng do script này đo:

- 91 trên 99 `experience` là chợ. 77 chợ có đúng một bộ tag giống hệt nhau.
- `culture` có ở 319 trên 406 điểm chơi. Tag mà ai cũng có thì không phân biệt được gì.
- Số liệu điền theo khuôn: 359/406 điểm có `visit_minutes.short` bằng 60, `popularity` chỉ có vài giá trị (0.72 chiếm 47%). Điểm nổi tiếng và điểm vô danh được chấm ngang nhau.
- Cả 191 quán ăn đều có nhãn `allergy-safe`, kể cả quán bún cua ốc.
- 63 điểm chơi cách mọi chỗ ngủ hơn 60 phút, tính cả 16 điểm của Lai Châu.
- Nhà hát Dân ca Quan họ Bắc Ninh (id `bac_ninh_museum`) thiếu cạnh tới 31 điểm còn lại của tỉnh.

**Số lượng:**

| | 23 tỉnh thường | 11 tỉnh trọng điểm |
|---|---|---|
| Điểm chơi (`attraction` + `experience`) | 24 đến 27 | 34 đến 37 |
| `restaurant` ăn được bữa chính | 10 | 12 |
| `lodging` | 5, có ít nhất 1 chỗ từ 300.000 đ trở xuống nếu ngoài đời có | 6, như bên trái |
| `hospital` / `pharmacy` / `shop` / `transport_hub` | 2 mỗi loại | 2 mỗi loại |
| Cộng | khoảng 48 | khoảng 60 |

Tổng cả nước khoảng 1.750, trần 1.950. Tỉnh trọng điểm: `ha_noi`, `ho_chi_minh_city`, `da_nang`, `khanh_hoa`, `lam_dong`, `quang_ninh`, `hue`, `ninh_binh`, `lao_cai`, `can_tho`, `an_giang`.

Quán cà phê và quán nước vẫn giữ được, nhưng gắn tag `cafe`, `beverage` hoặc `bar` và không tính vào định mức `restaurant`. Hiện 45 trên 191 quán thuộc nhóm này và chưa quán nào có tag.

## 4. Bỏ gì

Làm theo `don-dep.json`, đúng thứ tự:

1. **`bo` (71 id):** cây cầu giao thông, sân vận động, tên thành phố, `Football field`, `Showroom`, chỗ đã đóng cửa. Bỏ ngay.
2. **`trung` (8 cặp):** cùng một nơi. Bỏ bản `bo`, giữ bản `giu`.
3. **`doi_loai`:** Chè Cô Hương là quán ăn, không phải điểm tham quan.
4. **`bo_khi_da_co_thay_the` (31 id):** quán, chỗ ngủ, cửa hàng có tên rác. Chỉ bỏ sau khi tỉnh đó đã đủ định mức mới.
5. **`kiem_lai` (16 id):** tra nguồn. Đúng thì sửa tên cho tử tế rồi giữ, không tra ra thì bỏ.

Bỏ thêm, theo luật chứ không theo danh sách:

- Tỉnh nào có hơn 3 chợ trong nhóm điểm chơi thì giữ các chợ có bài Wikipedia, chợ phiên hoặc chợ nổi. Chợ dân sinh còn lại: bỏ.
- Gỡ mọi nhãn `allergy-safe:*` cũ. Chỉ gắn lại khi trang của quán ghi rõ. **Thiếu nhãn thì lịch từ chối; nhãn sai thì có người nhập viện.**
- Tag `culture` trên chợ, công viên, cầu: gỡ, trừ khi nơi đó có giá trị lịch sử hay văn hoá thật.

Giữ nguyên `id` của mọi POI còn lại, vì danh sách "Muốn đi" của người dùng lưu theo id. Tuyệt đối không bỏ 14 id mà test đang gọi tên: `bv_da_khoa_tinh_ninh_binh`, `cho_chu`, `cho_dem`, `dao_co_to`, `dinh_bao_dai`, `hang_mua`, `nam_nuong`, `nui_voi`, `puppy_farm`, `thac_datanla`, `the_reed_hotel`, `trang_an`, `vinh_ha_long`, `vuon_hoa_da_lat`.

## 5. Thêm gì

### 5.1. Thứ tự lấy điểm chơi

1. **Hạt giống trước.** Mỗi dòng trong `hat-giong.txt` là một cái tên cần đi xác minh. Danh sách này do Claude viết từ hiểu biết chung, chưa đối chiếu nguồn, nên coi là gợi ý chứ không phải dữ liệu. Tra không ra thì bỏ và ghi vào báo cáo.
2. **Bù bằng Overpass** cho những ô (tỉnh x sở thích) còn thiếu. Chỉ nhận đối tượng có tên riêng và có ít nhất một dấu hiệu đáng tin: thẻ `wikidata`, `wikipedia`, hoặc `website`. Rác hiện tại lọt vào vì bot cũ nhận mọi thứ có `tourism=attraction`.
3. **Vẫn thiếu thì để thiếu** và ghi rõ. Không bịa điểm để đủ số.

| Sở thích | Hỏi OSM bằng | Tag gắn cho POI (chọn những tag đúng thực tế) |
|---|---|---|
| beach | `natural=beach`, `leisure=beach_resort`, `place=island` | `beach`, `island`, `bay`, `swimming` |
| nature | `waterway=waterfall`, `natural=cave_entrance`, `boundary=national_park`, `leisure=nature_reserve`, `natural=water` có tên | `nature` cộng `waterfall`, `cave`, `national-park`, `forest`, `lake`, `mountain`, `garden` |
| adventure | `tourism=theme_park`, `leisure=water_park`, `aerialway=station`, bến thuyền du lịch | `hiking`, `trekking`, `cable-car`, `boat-tour`, `cruise`, `water-park`, `amusement-park` |
| wellness | `natural=hot_spring`, `leisure=spa`, `amenity=public_bath` | `wellness`, `spa`, `eco-resort` |
| spiritual | `amenity=place_of_worship` có `wikidata` | `pagoda`, `temple`, `spiritual` |
| culture | `tourism=museum`, `historic=*` có `wikidata` | `museum`, `history`, `heritage`, `architecture`, `ethnic-culture` |
| food (điểm chơi) | làng nghề ẩm thực, vườn trái cây, phố ẩm thực: chủ yếu từ hạt giống | `local-food`, `specialty`, `street-food` |
| photography | `tourism=viewpoint` | `viewpoint`, `photography` |
| nightlife | `highway=pedestrian` có tên, chợ đêm | `nightlife`, `walking-street` |
| shopping | `amenity=marketplace` có `wikidata`, `craft=*` | `shopping`, `market` |

Chỉ dùng tag có trong `config/score.json`, cộng các tag code đọc trực tiếp: `indoor`, `outdoor`, `pet-friendly`, `vegetarian-friendly`, `halal`, `vegan`, `step-free`, `steep`, `stairs`, `high-risk`, `cliff`, `deep-water`, `diving`, `rafting`, `craft`, `cafe`, `beverage`, `bar`. Tag khác thì thuật toán không thấy.

### 5.2. Mỗi cụm phải tự sống được

Sau sáp nhập, một tỉnh có thể gồm hai vùng cách nhau 150 km (Đà Lạt và Mũi Né, Pleiku và Quy Nhơn, Châu Đốc và Phú Quốc). Mỗi cụm có từ 4 điểm chơi trở lên phải có, trong bán kính 30 phút đi xe: 2 chỗ ngủ, 4 quán ăn phủ đủ sáng, trưa, tối, và 1 bệnh viện nếu vùng đó có. Cụm không đáp ứng được thì bỏ cả cụm, vì tám bước sẽ không bao giờ chọn nó.

## 6. Điền từng field

| Field | Lấy từ đâu | Không biết thì |
|---|---|---|
| `lat`, `lon` | OSM hoặc Wikidata. Phải nằm trong đa giác tỉnh ở `boundaries.geojson` (sai số 500 m) | Bỏ POI |
| `price_vnd` | Trang chính thức hoặc bảng giá vé. Nơi miễn phí ghi `1000`, là số dương nhỏ dùng làm dấu hiệu "miễn phí", vì validator từ chối số 0 | Ghi giá của nhóm tương tự và thêm vào `output/uoc-luong.csv` |
| `opening_hours` | Thẻ `opening_hours` của OSM hoặc trang chính thức. Đủ `mon` đến `sun` | Theo loại hình, ghi vào `uoc-luong.csv`. Chỉ dùng `00:00-23:59` cho nơi thật sự mở cả ngày |
| `visit_minutes` | Thời gian tham quan thật: chùa nhỏ 45, bảo tàng 90, vườn quốc gia 180 đến 240 | Theo loại hình, ghi vào `uoc-luong.csv` |
| `popularity` | Tính từ lượt xem Wikipedia tiếng Việt, công thức bên dưới | Bỏ trống field này. Code tự dùng 0,5 |
| `difficulty` | `easy`, `moderate`, `hard` theo địa hình thật | Bắt buộc với `attraction` |
| `source` | Link tới đúng đối tượng (`openstreetmap.org/node/...`, bài Wikipedia, trang của nơi đó) | Bỏ POI |
| `last_verified` | Ngày bot thật sự lấy dữ liệu | Không ghi cứng một ngày cho tất cả |
| `pet-friendly` | Thẻ `dog=yes` hoặc `leashed`, trang của nơi đó, hoặc không gian công cộng ngoài trời không bán vé | Không gắn |
| `vegetarian-friendly`, `vegan`, `halal` | Thẻ `diet:vegetarian`, `diet:vegan`, `diet:halal`, hoặc quán chay rõ ràng | Không gắn |

`popularity = 0,35 + 0,6 x log(1 + v) / log(1 + vmax)`, làm tròn 2 chữ số. `v` là lượt xem trung bình mỗi tháng trong 12 tháng gần nhất, `vmax` là lượt xem lớn nhất trong toàn bộ danh sách. Dùng log vì lượt xem chênh nhau hàng nghìn lần; không có log thì vài điểm rất nổi tiếng được gần 1, còn lại dồn sát đáy.

**Nguyên tắc chung: định mức là câu hỏi, không phải mệnh lệnh.** Không đạt thì báo thiếu. Không gắn thêm tag, không bớt phút, không đổi giờ để qua cổng.

## 7. Nguồn và giới hạn sử dụng

| Nguồn | Dùng cho | Luật phải theo |
|---|---|---|
| Overpass | Quét điểm trong vùng | Gửi POST, có `User-Agent` nêu tên bot. Từ tháng 4/2026 máy chủ chính siết kiểm tra, có người dùng bị trả 406 cho tới khi thêm `User-Agent`. Gặp 406, 429 hoặc 504 thì nghỉ và giãn thời gian, không bắn lại liên tục |
| Nominatim | Chỉ tra toạ độ của một cái tên cụ thể | Tối đa 1 yêu cầu mỗi giây, một luồng, phải lưu cache, có `User-Agent` riêng. [Chính sách](https://operations.osmfoundation.org/policies/nominatim/) **cấm** tải toàn bộ POI trong một vùng, nên không dùng để quét quanh hub như bản v3.2 |
| Wikidata, Wikipedia | Toạ độ, mô tả, lượt xem | Có `User-Agent`, gửi lần lượt từng yêu cầu. Lượt xem: `wikimedia.org/api/rest_v1/metrics/pageviews/per-article/vi.wikipedia/all-access/user/{bài}/monthly/{từ}/{đến}` |
| OSRM demo | Giờ và km đường bộ | Máy chủ trình diễn, cấm dùng nặng. Cả nước chỉ cần 34 lượt gọi, giãn ít nhất 5 giây mỗi lượt, lưu cache |

`User-Agent` ghi tên bot và link repo bot. Không ghi email hay tên thật của ai.

## 8. Cạnh (`edges.json`)

Bản này bỏ thiết kế k láng giềng gần nhất, cạnh cầu nối và Union-Find của v3.2. Mỗi tỉnh dưới 70 điểm, nên lấy thẳng ma trận đầy đủ cho cả tỉnh.

1. Mỗi tỉnh gọi một lần: `/table/v1/driving/{lon,lat;...}?annotations=duration,distance`. Chú ý OSRM nhận **kinh độ trước**. Máy chủ báo quá số điểm thì chia thành các khối.
2. Mỗi cặp lưu một cạnh, `from < to` theo thứ tự chữ cái. `minutes` là trung bình hai chiều, làm tròn, tối thiểu 1. `km` cũng lấy trung bình, 2 chữ số thập phân. `cost_vnd = round(km x 12) x 1000`.
3. Ô nào OSRM trả `null` (thường là đảo): `km` bằng khoảng cách chim bay x 1,3; `minutes` theo 40 km/h; nếu một đầu ở đảo thì theo 28 km/h cộng 25 phút chờ tàu. Ghi các cặp này vào `output/canh-uoc-luong.csv`.
4. Tính lại toàn bộ cạnh, không giữ cạnh cũ, để cả file dùng một thước đo.

Ma trận đầy đủ thì luôn liên thông. Test đòi dữ liệu gốc có ít nhất một bộ ba vi phạm bất đẳng thức tam giác cũng tự đạt: chỉ riêng việc làm tròn phút đã sinh ra hàng nghìn trường hợp (mô phỏng 1.640 điểm: 5.096). Không cần tạo vi phạm nhân tạo.

## 9. Các bước làm

Bot tách ba file curated theo đợt và ghi `output/provinces/<tỉnh>.json` như v3.2, để nhiều worker không ghi chung một file. Chỉ một worker gộp kết quả cuối.

Tỉnh nào đã đủ định mức mới thì bỏ luôn các id `bo_khi_da_co_thay_the` của tỉnh đó, trước khi chạy cổng. Script coi id còn sót là chưa đạt.

- [ ] **Bước 1. Dọn nền.** Áp mục 4 (trừ nhóm chờ thay thế). Chạy `node kiem-tra-data.mjs <repo> --chi-tiet`, lưu kết quả làm mốc.
- [ ] **Bước 2. Thử một tỉnh: `da_nang`.** Làm trọn từ điểm chơi tới cạnh. Cổng: `node kiem-tra-data.mjs <repo> --tinh=da_nang` ra `ĐẠT HẾT`. Dừng ở đây cho A mở web, lập một chuyến 3 ngày sở thích Biển và đọc bằng mắt. Sai cách làm thì sửa khi mới có một tỉnh.
- [ ] **Bước 3. Đợt 1, chỗ đau nhất:** `lai_chau` (chưa có chỗ ngủ), `dong_nai` và `phu_tho` (thiếu quán), `khanh_hoa`, `an_giang`, `quang_ngai`, `gia_lai`, `quang_tri`, `thanh_hoa`, `hung_yen`. Cổng: chạy script với `--tinh=` là đúng 10 tỉnh này, rồi `npm run health`.
- [ ] **Bước 4. Đợt 2, trọng điểm, biển và miền Tây:** `ha_noi`, `ho_chi_minh_city`, `hue`, `quang_ninh`, `hai_phong`, `lam_dong`, `ninh_binh`, `lao_cai`, `can_tho`, `ca_mau`, `vinh_long`, `dong_thap`, `nghe_an`, `ha_tinh`, `dak_lak`. Cổng như bước 3.
- [ ] **Bước 5. Đợt 3, còn lại:** `tay_ninh`, `cao_bang`, `bac_ninh`, `tuyen_quang`, `son_la`, `thai_nguyen`, `dien_bien`, `lang_son`. Cổng như bước 3.
- [ ] **Bước 6. Gộp 34 tỉnh**, tính lại cạnh, chạy cổng cuối.

**Cổng cuối.** Chạy ở thư mục gốc repo, tất cả phải đạt:

```bash
npm run validate:data:strict                    # 0 lỗi, 0 cảnh báo
node <đường-dẫn>/kiem-tra-data.mjs .            # ĐẠT HẾT
npm run health                                  # lịch hỏng 0, lịch lành từ 236, bị Validate bỏ tối đa 15%
npx vitest run --fileParallelism=false          # 434 passed
npm run e2e
git status --short                              # chỉ có data/pois.json và data/edges.json
```

`health` hôm nay là 228 lịch lành trên 304. Mốc 236 là 228 cộng 8 chuyến Lai Châu đang bị từ chối vì thiếu chỗ ngủ. Luôn có 12 chuyến bị từ chối đúng luật (số tỉnh nhiều hơn số ngày), và một phần bị từ chối vì ngân sách quá thấp. Không cố đưa số từ chối về 0.

Test nào gãy ở cổng cuối thì ghi tên test, giá trị mong đợi, giá trị nhận được, rồi báo A. Không sửa test, không sửa dữ liệu cho vừa test.

**Báo cáo nộp kèm PR:** bảng của script trước và sau; các ô còn thiếu và lý do; hạt giống không xác minh được; số dòng trong `uoc-luong.csv` và `canh-uoc-luong.csv`; 5 lịch mẫu (Đà Nẵng biển, Khánh Hoà nghỉ dưỡng, Lào Cai phiêu lưu, An Giang tâm linh, Hà Nội ẩm thực).

## 10. Đã đổi gì so với v3.2

| v3.2 | v4 | Lý do |
|---|---|---|
| Nền `3ff2748` | `75593d0` cộng bản sửa tám bước | Select giờ tính cả tiền, và thiếu bữa hay thiếu phòng thì từ chối |
| Định mức theo tổng số và loại POI | Thêm định mức theo từng sở thích | Đủ 50 điểm mà toàn chợ và bảo tàng thì người thích biển vẫn trắng tay |
| 1.850 đến 2.100 POI, đo giờ rồi siết trần | Khoảng 1.750, trần 1.950, D nâng giờ chờ của test | Mô phỏng 1.640 điểm mất 3,3 giây, 2.104 điểm mất 7,2 giây, trần cũ 5 giây. Phần chậm là vòng lặp kiểm tra trong test; Dijkstra chỉ mất 0,4 giây |
| Ít nhất 75% điểm có `short` từ 45 đến 75 phút | Thời gian thật | Dưới khoảng 53 đến 65 phút không được thêm suất nào |
| Giá tối thiểu 10.000 đ | Giá thật, miễn phí ghi 1.000 đ | Nhóm 6 người đi 10 chỗ miễn phí bị tính oan 600.000 đ |
| Mỗi tỉnh ít nhất 3 quán vừa `pet-friendly` vừa chay, 5 quán `allergy-safe:shellfish` | Chỉ gắn khi có bằng chứng, thiếu thì báo | Ép số lượng là ép agent bịa. Trang web hiện cũng chưa hỏi dị ứng hay chế độ ăn |
| `packed` phải đủ 5 đến 6 điểm mỗi ngày | Bỏ chỉ tiêu này | Mô phỏng một tỉnh dày đặc, giờ tham quan thật: đạt 4,7 đến 5,0 |
| `S1` đến `S6` không được từ chối chuyến nào | `npm run health` và script chấm | Có những chuyến phải từ chối mới đúng |
| Nominatim quét quanh hub | Chỉ Overpass quét | Chính sách Nominatim cấm |
| k-NN, cầu nối, Union-Find | Ma trận đầy đủ | Ít code hơn và luôn liên thông |
| Mọi test xanh, không đụng test | D đóng băng dữ liệu cho test trước | 14 test buộc phải gãy khi dữ liệu tốt lên |

## 11. Để dành cho đợt sau, không làm trong PR này

- Cho `price_vnd` bằng 0: `filter.js` đã chấp nhận, chỉ `dataValidator.js` còn chặn.
- Phố đêm: cho ngày bắt đầu muộn hơn, hoặc thêm một suất buổi tối. Chưa sửa thì dữ liệu nightlife có thêm cũng ít được dùng.
- Hỏi dị ứng và chế độ ăn trên trang web. Tám bước đã xử lý được, trang web chưa hỏi.
- Thêm `craft`, `orchard` vào `interestTags`, để làng nghề và vườn trái cây tự khớp sở thích.
