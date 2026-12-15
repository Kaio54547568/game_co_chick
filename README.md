# Global Success Wulin

**Tam Niên Anh Ngữ · Nhất Thống Võ Lâm**

Game nhập vai kiếm hiệp học tiếng Anh theo 30 Unit của Global Success lớp 10, 11 và 12. Thế giới, nhân vật, cảnh mở đầu và võ đài dùng **Three.js thuần**. React quản lý giao diện, câu hỏi và tiến độ học.

## Chơi thử trên máy

Dùng Node.js 24 và npm. Trình duyệt cần hỗ trợ WebGL 2 để khám phá thế giới 3D.

```sh
npm ci
npm run dev
```

Mở [localhost:3000](http://localhost:3000) hoặc địa chỉ Vite in ra trong terminal. Chọn Nam Tiêu Dao hoặc Nữ Linh Lung, đặt tên và vào Sơn Môn. Đến gần Bang Chủ rồi bấm **E** để nhận hướng dẫn. Nếu đã có hồ sơ, chọn **Chơi tiếp**.

Ở mỗi Unit, người chơi có thể gặp các Hộ Pháp, học từ ở Tàng Kinh Các, luyện tập tại Võ Luyện Đài và khám phá các đạo cụ. Đạt **70% tiến độ** để mở cổng Ma Giáo Cấm Địa. Unit 3, 6 và 10 của mỗi lớp có Boss hai giai đoạn; các Unit khác có thử thách tinh anh.

## Điều khiển

| Thao tác | Máy tính | Điện thoại |
| --- | --- | --- |
| Di chuyển | WASD hoặc phím mũi tên; giữ Shift để chạy | Cần điều khiển ảo |
| Tương tác | E hoặc nhấp vào mục tiêu gần | Nút tương tác hoặc chạm mục tiêu |
| Đổi mục tiêu gần | Tab hoặc Q | Chọn mục tiêu trên thanh dưới |
| Xoay góc nhìn | Kéo bằng nút chuột phải hoặc giữa | Vuốt trên vùng cảnh |
| Đổi camera | C hoặc Cài đặt | Cài đặt |

Bấm vào cảnh để nhận phím nếu vừa thao tác với menu. Con lăn thu phóng; **R** đặt lại hướng camera, **M** thu/mở bản đồ, **F2** bật/tắt hiển thị vùng va chạm và bán kính tương tác.

Trong **Cài đặt**, chọn **Kiếm Hiệp 3D** để nhìn chéo từ trên cao, **Vai Nhân Vật** để theo sát nhân vật hoặc **Toàn Cảnh** để quan sát đường đi. Có thể bật **Hiển thị FPS** và thay đổi chất lượng ngay trong game:

- **Thấp:** tắt bóng động và hiệu ứng quầng sáng, giảm cây cối và hạt. Nên thử trước nếu máy bị giật.
- **Trung bình:** tăng chi tiết, có bóng động và quầng sáng.
- **Cao:** bóng sắc nét hơn, mật độ cảnh và giới hạn độ phân giải cao hơn.

Nếu không khởi tạo được WebGL 2, dùng **Học từ** hoặc **Luyện tập** rồi chọn **Thử lại** khi trình duyệt hỗ trợ 3D.

## Lưu tiến độ

Game lưu tự động trong `localStorage` của đúng trình duyệt và địa chỉ đang chơi. Bản chạy ở localhost hoặc một tên miền Preview không tự nhận hồ sơ từ tên miền chính.

- Hồ sơ, vật phẩm và tiến độ: `phuong_chick_english_wulin_save_v1`. Giữ nguyên khóa để đọc được hồ sơ từ bản 2D.
- Chất lượng, camera và trạng thái FPS: `global_success_wulin_3d_settings_v1`. Đổi đồ họa không đặt lại hồ sơ.

Không xóa dữ liệu trang nếu muốn giữ tiến độ trên máy.

## Mã nguồn

```text
content/global-success/         Nội dung học theo lớp và Unit
src/
├── App.tsx                     Vòng đời thế giới, hồ sơ và các màn hình
├── components/                 HUD, hội thoại, bản đồ, bài tập và võ đài
├── game/
│   ├── EventBus.ts             Sự kiện giữa React và thế giới
│   └── levels/levelConfig.ts   Tọa độ gốc, NPC, đạo cụ, quái từng Unit
├── game3d/
│   ├── index.ts                createGame3D() và Game3DHandle
│   ├── WorldEngine3D.ts        Vòng đời thế giới và xử lý sự kiện
│   ├── LevelBuilder3D.ts       Dựng và giải phóng từng bản đồ
│   ├── core/                   Renderer, chất lượng, tài nguyên và tọa độ
│   ├── world/                  Địa hình, công trình, khí hậu và ánh sáng
│   ├── entities/               Nhân vật, NPC, kẻ địch, Boss và đạo cụ
│   ├── camera/ + input/        Camera, bàn phím, chuột và cảm ứng
│   ├── physics/ + interaction/  Va chạm, chọn mục tiêu và nhãn trong cảnh
│   └── combat/ + preview/ + vfx/  Võ đài, chọn nhân vật và hiệu ứng
└── services/                   Tiến độ, đánh giá câu trả lời, âm thanh và lưu game
tests/                          Kiểm thử nghiệp vụ và các bộ kiểm thử game3d/
tools/visual_qa_3d.mjs          Kiểm tra trình duyệt với hồ sơ giả lập
```

Tọa độ logic vẫn dùng bản đồ 3.200 × 2.000. `CoordinateMapper` chuyển 20 đơn vị logic thành một mét trên mặt phẳng XZ. Khi đổi Unit, giải phóng tài nguyên của cảnh cũ theo phạm vi của `ResourceTracker`, không hủy texture do bộ nhớ đệm dùng chung sở hữu.

## Kiểm thử và đóng gói

```sh
npx tsc --noEmit
npm test
npm run build
npm run preview
```

Để chạy thêm kiểm tra hình ảnh, dừng các phiên Vite đang giữ cổng 3000 và 4173. Sau khi build, cài các công cụ QA cục bộ rồi chạy:

```sh
npm install --no-save --package-lock=false playwright pngjs
npx playwright install chromium
node tools/visual_qa_3d.mjs
```

Ảnh và báo cáo mặc định nằm trong `tools/qa_3d_screenshots/`, không đưa vào Git. Xem [ma trận kiểm tra và ngân sách hiệu năng](docs/migration-3d/07_TESTING_QA_PERFORMANCE_AND_ACCEPTANCE.md) và [kết quả từng giai đoạn](docs/migration-3d/MIGRATION_STATUS.md). Đo FPS trên thiết bị thật; kết quả của trình dựng hình phần mềm không đại diện cho GPU điện thoại hay máy tính.

### Bản tĩnh cho Vercel

- Lệnh build: `npm run build`. Chỉ phát hành **`dist/`**. Không cần Function phục vụ game.
- Dev lấy ảnh từ `assets/game/`; build lấy bản tương ứng trong `public/assets/game/`. Khi thay ảnh, đồng bộ hai nơi và thử lại bằng `npm run preview`.
- Bốn ảnh tổng hợp dùng để duyệt mỹ thuật vẫn nằm trong kho mã nhưng không được đóng gói. Ảnh chân dung, thẻ Unit, tài nguyên giao diện và ảnh dự phòng vẫn được giữ.
- Không đặt tài liệu nguồn hoặc ảnh tham chiếu trong thư mục game. Vite và cấu hình định tuyến Vercel chặn `/assets/source` và `/assets/references` bằng HTTP 403. Khi thử một bản Preview mới, kiểm tra lại hai đường dẫn này, MIME của ảnh và việc tải lại đường dẫn con của ứng dụng.
