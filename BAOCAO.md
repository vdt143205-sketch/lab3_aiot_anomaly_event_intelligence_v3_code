# BÁO CÁO LAB 3: AIoT Anomaly Detection & Event Intelligence

## 1. Phân tích hệ thống

### 1.1. Mục tiêu hệ thống

Hệ thống được xây dựng để phát hiện bất thường trong chuỗi thời gian IoT, cụ thể là dữ liệu nhiệt độ môi trường từ cảm biến. Điểm quan trọng của bài lab không chỉ là dự đoán `is_anomaly`, mà còn chuyển kết quả của mô hình thành sự kiện có ý nghĩa vận hành như `event_type`, `severity`, `decision` và log cảnh báo.

Luồng xử lý chính:

```text
Clean telemetry
-> feature window
-> anomaly model
-> anomaly_score
-> threshold
-> event_type
-> severity
-> decision
-> anomaly_event_log.csv
-> API /detect-anomaly
```

![AIoT event data](AIoT_event_data.png)

### 1.2. Dữ liệu đầu vào

Dataset sử dụng là `ambient_temperature_system_failure.csv`, dữ liệu public từ Numenta Anomaly Benchmark. Dữ liệu gồm:

- `timestamp`: thời điểm ghi nhận dữ liệu.
- `value`: giá trị nhiệt độ/cảm biến.
- `label`: nhãn bất thường, dùng để đánh giá mô hình khi test.

Project có dữ liệu trong thư mục `data/`:

- `data/ambient_temperature_system_failure.csv`
- `data/ambient_temperature_system_failure_labeled.csv`
- `data/sample_ambient_temperature_system_failure.csv`

Ảnh minh họa quá trình lấy và quan sát dữ liệu:

![Download dataset](download.png)

![Dataset public](dataset_public.png)

![Timestamp](timestamp.png)

### 1.3. Tạo đặc trưng cho chuỗi thời gian

Sau khi đọc dữ liệu, hệ thống tạo thêm các feature để mô tả trạng thái gần đây của cảm biến. Các feature chính gồm:

| Feature | Ý nghĩa |
| --- | --- |
| `value` | Giá trị cảm biến hiện tại |
| `hour` | Giờ trong ngày, giúp mô hình học chu kỳ thời gian |
| `dayofweek` | Ngày trong tuần |
| `rolling_mean_12` | Trung bình trượt 12 điểm gần nhất |
| `rolling_std_12` | Độ lệch chuẩn trượt 12 điểm |
| `rolling_mean_36` | Trung bình trượt 36 điểm |
| `delta_1` | Mức thay đổi so với điểm liền trước |
| `delta_3` | Mức thay đổi so với 3 điểm trước |
| `zscore_rolling` | Mức lệch so với phân bố gần đây |
| `is_stuck_candidate` | Dấu hiệu cảm biến bị đứng giá trị |

Các đặc trưng này giúp mô hình không chỉ nhìn một giá trị đơn lẻ, mà còn hiểu được xu hướng, dao động và mức lệch khỏi hành vi gần đây.

![Feature engineering](feature.png)

### 1.4. Mô hình phát hiện bất thường

Project sử dụng mô hình chính là **Isolation Forest**. Đây là mô hình phù hợp cho anomaly detection vì có thể học vùng dữ liệu bình thường và đánh dấu các điểm khó giống với phần lớn dữ liệu là bất thường.

Quy trình train:

1. Nạp dataset và tạo feature.
2. Chia train/test theo thời gian, không chia ngẫu nhiên.
3. Train Isolation Forest trên dữ liệu train.
4. Tính raw anomaly score.
5. Chuẩn hóa score về khoảng `[0, 1]`.
6. Chọn threshold từ phân bố score của tập train normal để tránh data leakage.
7. Test trên tập dữ liệu tương lai.
8. Lưu model và log sự kiện.

Kết quả mô hình Isolation Forest:

| Chỉ số | Giá trị |
| --- | ---: |
| Precision | 0.2401 |
| Recall | 0.5675 |
| F1-score | 0.3374 |
| Threshold | 0.6091 |
| Train rows | 4723 |
| Test rows | 2544 |
| True Positive | 206 |
| False Positive | 652 |
| False Negative | 157 |
| True Negative | 1529 |

Kết quả này cho thấy mô hình bắt được một phần đáng kể anomaly thật, nhưng vẫn còn nhiều cảnh báo sai. Trong hệ thống AIoT thực tế, vì vậy không nên dùng trực tiếp `anomaly_score` để điều khiển thiết bị, mà cần thêm tầng sự kiện và quyết định an toàn.

![Test model](Test_model.png)

![Detected anomaly](detected_anomaly.png)

### 1.5. Neural Autoencoder demo

Ngoài Isolation Forest, project có thêm demo **MLP Autoencoder**. Ý tưởng của Autoencoder là học cách tái tạo lại cửa sổ dữ liệu bình thường. Khi dữ liệu bất thường xuất hiện, mô hình tái tạo kém hơn, làm `reconstruction_mse` tăng cao.

Kết quả Autoencoder demo:

| Chỉ số | Giá trị |
| --- | ---: |
| Precision | 0.1645 |
| Recall | 0.1763 |
| F1-score | 0.1702 |
| Threshold MSE | 0.046579 |
| Window size | 24 |
| MSE mean | 0.036253 |
| MSE max | 0.283813 |

Trong bài này, Autoencoder chủ yếu dùng để minh họa hướng tiếp cận neural network. Mô hình triển khai API chính vẫn là Isolation Forest.

![Neural autoencoder](Neural.png)

### 1.6. Tầng Event Intelligence

Sau khi mô hình tạo ra `anomaly_score`, hệ thống chuyển kết quả thành event có cấu trúc. Đây là điểm khác biệt quan trọng giữa việc test model trong notebook và xây dựng hệ thống AIoT vận hành được.

Các trường event gồm:

- `event_type`: loại bất thường, ví dụ `TEMPERATURE_ANOMALY`, `SUDDEN_JUMP_OR_DROP`, `SENSOR_STUCK_CANDIDATE`.
- `severity`: mức độ nghiêm trọng `LOW`, `MEDIUM`, `HIGH`.
- `decision`: quyết định xử lý như `NO_ALERT`, `CREATE_WARNING_EVENT`, `CREATE_ALERT_AND_REQUIRE_HUMAN_CHECK`.
- `explanation`: giải thích ngắn gọn lý do bất thường.
- `safety_note`: ghi chú an toàn, không tự động điều khiển thiết bị khi chưa xác nhận.

Ví dụ mapping:

```text
anomaly_score >= threshold
-> is_anomaly = true
-> xác định event_type
-> xác định severity
-> sinh decision
-> ghi anomaly_event_log.csv
```

### 1.7. API triển khai

Hệ thống deploy bằng FastAPI trong `src/app.py`. Các endpoint chính:

| Endpoint | Chức năng |
| --- | --- |
| `/` | Mở giao diện dashboard |
| `/health` | Kiểm tra API và model đã load chưa |
| `/model-info` | Trả thông tin model, threshold, metrics, feature |
| `/detect-anomaly` | Nhận telemetry history và trả kết quả phát hiện bất thường |

API `/detect-anomaly` nhận một danh sách telemetry history. Hệ thống khuyến nghị gửi tối thiểu 36 điểm để rolling feature ổn định.

### 1.8. Danh sách toàn bộ API

FastAPI cung cấp 4 API chính. Khi server chạy tại `http://127.0.0.1:8001`, có thể truy cập các endpoint sau:

| Method | Endpoint | Chức năng | Input | Output |
| --- | --- | --- | --- | --- |
| `GET` | `/` | Mở giao diện dashboard web | Không có | File `index.html` nếu tồn tại, hoặc JSON thông báo |
| `GET` | `/health` | Kiểm tra trạng thái API và model | Không có | JSON gồm `status`, `model_loaded`, `model_bundle_path` |
| `GET` | `/model-info` | Lấy thông tin model đang deploy | Không có | JSON gồm tên model, version, threshold, feature, metrics |
| `POST` | `/detect-anomaly` | Phát hiện bất thường từ telemetry history | JSON chứa danh sách điểm telemetry | JSON gồm `model_output`, `event`, `api_check` |

#### API `GET /`

Endpoint này dùng để mở giao diện dashboard. Nếu thư mục `src/interface/` có file `index.html`, API sẽ trả về giao diện web.

URL:

```text
http://127.0.0.1:8001/
```

Kết quả:

- Trả về dashboard nếu file giao diện tồn tại.
- Nếu không có dashboard, trả về JSON:

```json
{
  "message": "Dashboard files not found.",
  "docs": "/docs"
}
```

#### API `GET /health`

Endpoint này dùng để kiểm tra API có chạy không và model đã được load chưa.

URL:

```text
http://127.0.0.1:8001/health
```

Ví dụ output:

```json
{
  "status": "ok",
  "model_loaded": true,
  "model_bundle_path": "models/anomaly_model_bundle_iforest_v2.joblib"
}
```

Ý nghĩa:

- `status`: trạng thái API.
- `model_loaded`: `true` nếu model đã được load thành công.
- `model_bundle_path`: đường dẫn file model bundle đang sử dụng.

#### API `GET /model-info`

Endpoint này trả về thông tin chi tiết của model đang deploy.

URL:

```text
http://127.0.0.1:8001/model-info
```

Ví dụ output:

```json
{
  "model_loaded": true,
  "model_name": "IsolationForest anomaly detector",
  "model_version": "iforest_v2",
  "input": "history of telemetry points with timestamp and value",
  "output": "anomaly_score, is_anomaly, threshold_used, event_type, severity, decision",
  "threshold": 0.6091,
  "feature_columns": [
    "value",
    "hour",
    "dayofweek",
    "rolling_mean_12",
    "rolling_std_12",
    "rolling_mean_36",
    "delta_1",
    "delta_3",
    "zscore_rolling",
    "is_stuck_candidate"
  ],
  "metrics": {
    "precision": 0.2401,
    "recall": 0.5675,
    "f1_score": 0.3374
  }
}
```

Ý nghĩa:

- `model_name`: tên mô hình đang dùng.
- `model_version`: phiên bản model.
- `threshold`: ngưỡng phát hiện bất thường.
- `feature_columns`: danh sách feature đầu vào của model.
- `metrics`: kết quả đánh giá model trên tập test.

Nếu chưa có model, API trả:

```json
{
  "model_loaded": false,
  "message": "Chưa có model. Hãy chạy: python src/download_data.py && python src/train_anomaly.py"
}
```

#### API `POST /detect-anomaly`

Endpoint này là API quan trọng nhất của hệ thống. API nhận một cửa sổ dữ liệu telemetry, tạo feature cho điểm mới nhất, tính anomaly score và trả về event intelligence.

URL:

```text
http://127.0.0.1:8001/detect-anomaly
```

Request body:

```json
{
  "history": [
    {
      "timestamp": "2013-07-11 00:00:00",
      "value": 24.8,
      "device_id": "nab_office_temp_sensor_01"
    },
    {
      "timestamp": "2013-07-11 01:00:00",
      "value": 24.5,
      "device_id": "nab_office_temp_sensor_01"
    }
  ]
}
```

Các trường input:

| Trường | Kiểu dữ liệu | Ý nghĩa |
| --- | --- | --- |
| `history` | Array | Danh sách telemetry gần nhất |
| `timestamp` | String | Thời điểm ghi nhận dữ liệu |
| `value` | Float | Giá trị cảm biến |
| `device_id` | String | Mã thiết bị/cảm biến |

Hệ thống nên nhận tối thiểu 36 điểm trong `history` để các feature rolling ổn định.

Ví dụ output:

```json
{
  "model_output": {
    "raw_score": 0.600416,
    "anomaly_score": 0.7428,
    "threshold_used": 0.6091,
    "is_anomaly": true,
    "model_version": "iforest_v2"
  },
  "event": {
    "event_type": "TEMPERATURE_ANOMALY",
    "device_id": "nab_office_temp_sensor_01",
    "timestamp": "2013-07-12 10:00:00",
    "value": 26.5,
    "severity": "MEDIUM",
    "decision": "CREATE_WARNING_EVENT",
    "explanation": "anomaly score is above operating threshold",
    "safety_note": "Không tự động điều khiển thiết bị khi anomaly cao; cần xác nhận hoặc rule an toàn."
  },
  "api_check": {
    "latency_ms": 51.62,
    "input_points": 36,
    "warnings": []
  }
}
```

Ý nghĩa output:

| Nhóm | Trường | Ý nghĩa |
| --- | --- | --- |
| `model_output` | `raw_score` | Điểm bất thường gốc từ model |
| `model_output` | `anomaly_score` | Điểm bất thường đã chuẩn hóa về `[0, 1]` |
| `model_output` | `threshold_used` | Ngưỡng dùng để quyết định anomaly |
| `model_output` | `is_anomaly` | Kết quả phát hiện bất thường |
| `event` | `event_type` | Loại sự kiện bất thường |
| `event` | `severity` | Mức độ nghiêm trọng |
| `event` | `decision` | Quyết định xử lý |
| `event` | `explanation` | Giải thích lý do |
| `api_check` | `latency_ms` | Thời gian xử lý API |
| `api_check` | `input_points` | Số điểm telemetry đã gửi |
| `api_check` | `warnings` | Cảnh báo nếu dữ liệu đầu vào chưa đủ tốt |

Nếu gửi ít hơn 36 điểm, API vẫn xử lý nhưng trả thêm cảnh báo:

```json
{
  "warnings": [
    "history có ít hơn 36 điểm; rolling feature có thể chưa ổn định."
  ]
}
```

Nếu model chưa được train hoặc chưa load, API trả:

```json
{
  "error": "Model chưa được train. Hãy chạy: python src/train_anomaly.py"
}
```

#### Tài liệu API tự động

FastAPI tự sinh trang tài liệu API. Sau khi chạy server, có thể mở:

```text
http://127.0.0.1:8001/docs
```

Trang `/docs` cho phép xem schema input/output và test trực tiếp endpoint `/detect-anomaly` trên trình duyệt.

## 2. Trình bày về Jupyter Notebook

Notebook chính của project là:

```text
notebooks/01_anomaly_detection_event_intelligence.ipynb
```

Notebook được dùng để chạy từng bước xử lý dữ liệu, train model, đánh giá, vẽ biểu đồ và phân tích kết quả trước khi deploy API.

### 2.1. Cách chạy Jupyter Notebook

Trước khi chạy notebook, mở terminal tại thư mục project:

```bash
cd lab3_aiot_anomaly_event_intelligence_v3_code
```

Kích hoạt môi trường ảo trên Windows:

```bash
.venv\Scripts\activate
```

Cài các thư viện cần thiết nếu chưa cài:

```bash
pip install -r requirements.txt
```

Mở Jupyter Notebook:

```bash
jupyter notebook notebooks/01_anomaly_detection_event_intelligence.ipynb
```

Sau khi trình duyệt mở notebook, chạy các cell từ trên xuống dưới. Khi chạy, cần quan sát các phần chính sau:

- Dataset đã được nạp đúng chưa.
- Các feature như rolling mean, delta, z-score đã được tạo chưa.
- Model Isolation Forest đã train thành công chưa.
- Các metric như Precision, Recall, F1-score có được in ra không.
- Biểu đồ anomaly score và detected anomaly có hiển thị không.
- File output như `iforest_metrics.json`, `anomaly_event_log.csv`, model `.joblib` có được sinh ra không.

Nếu muốn chạy notebook trong VS Code, có thể mở file:

```text
notebooks/01_anomaly_detection_event_intelligence.ipynb
```

Sau đó chọn kernel Python trong `.venv` và bấm **Run All**.

### 2.2. Các phần chính trong notebook

1. Chuẩn bị môi trường và import thư viện.
2. Nạp dataset public.
3. Quan sát chuỗi thời gian.
4. Tạo feature cho anomaly detection.
5. Chia train/test theo thời gian.
6. Train baseline model Isolation Forest.
7. Đánh giá bằng Precision, Recall, F1-score và confusion matrix.
8. Vẽ anomaly score và điểm anomaly.
9. Chuyển model output thành AIoT event.
10. Demo Neural Autoencoder.
11. So sánh test model trong notebook và deploy model qua API.
12. Phân tích hệ thống sau khi chạy.

### 2.3. Vai trò của Jupyter trong bài lab

Jupyter Notebook giúp quan sát rõ từng bước của pipeline. Khi làm trong notebook, người học có thể xem dữ liệu, kiểm tra feature, chạy train/test, nhìn biểu đồ và phân tích vì sao mô hình dự đoán một điểm là bất thường.

Điểm khác nhau giữa notebook và API:

| Nội dung | Notebook | API deploy |
| --- | --- | --- |
| Mục đích | Phân tích, train, test, đánh giá | Phục vụ hệ thống chạy online |
| Input | Toàn bộ dataset hoặc tập test | Một cửa sổ telemetry mới |
| Output | Metrics, chart, event log | JSON response |
| Người dùng | Người phát triển/mô hình | Dashboard hoặc hệ thống IoT |
| Tính chất | Offline | Online/service |

### 2.4. Hình ảnh minh họa quá trình chạy notebook

Ảnh quan sát dữ liệu public:

![Dataset public](dataset_public.png)

Ảnh xử lý timestamp:

![Timestamp](timestamp.png)

Ảnh tạo feature:

![Feature](feature.png)

Ảnh test model:

![Test model](Test_model.png)

Ảnh phát hiện anomaly:

![Detected anomaly](detected_anomaly.png)

Ảnh Neural Autoencoder:

![Neural](Neural.png)

## 3. Demo hệ thống

### 3.1. Chạy API

Sau khi train model, chạy API bằng lệnh:

```bash
uvicorn src.app:app --host 127.0.0.1 --port 8001 --reload
```

Sau đó mở dashboard:

```text
http://127.0.0.1:8001/
```

Hoặc mở tài liệu API:

```text
http://127.0.0.1:8001/docs
```

### 3.2. Kiểm tra model

Kết quả `/health` cho thấy model đã được load:

```json
{
  "status": "ok",
  "model_loaded": true,
  "model_bundle_path": "models/anomaly_model_bundle_iforest_v2.joblib"
}
```

Kết quả `/model-info`:

```json
{
  "model_loaded": true,
  "model_name": "IsolationForest anomaly detector",
  "model_version": "iforest_v2",
  "threshold": 0.6091,
  "input": "history of telemetry points with timestamp and value",
  "output": "anomaly_score, is_anomaly, threshold_used, event_type, severity, decision"
}
```

### 3.3. Input demo

File `input.json` chứa telemetry history gồm 36 điểm. Một phần dữ liệu đầu vào:

```json
[
  {
    "timestamp": "2013-07-11 00:00:00",
    "value": 24.8,
    "device_id": "nab_office_temp_sensor_01"
  },
  {
    "timestamp": "2013-07-11 01:00:00",
    "value": 24.5,
    "device_id": "nab_office_temp_sensor_01"
  }
]
```

### 3.4. Output demo

Kết quả trong `output.json`:

```json
{
  "model_output": {
    "raw_score": 0.600416,
    "anomaly_score": 0.7428,
    "threshold_used": 0.6091,
    "is_anomaly": true,
    "model_version": "iforest_v2"
  },
  "event": {
    "event_type": "TEMPERATURE_ANOMALY",
    "device_id": "nab_office_temp_sensor_01",
    "timestamp": "2013-07-12 10:00:00",
    "value": 26.5,
    "severity": "MEDIUM",
    "decision": "CREATE_WARNING_EVENT",
    "explanation": "anomaly score is above operating threshold"
  },
  "api_check": {
    "latency_ms": 51.62,
    "input_points": 36,
    "warnings": []
  }
}
```

Phân tích kết quả demo:

- `anomaly_score = 0.7428` lớn hơn `threshold_used = 0.6091`.
- Do đó `is_anomaly = true`.
- Hệ thống sinh event loại `TEMPERATURE_ANOMALY`.
- Mức độ là `MEDIUM`.
- Quyết định là `CREATE_WARNING_EVENT`, tức tạo cảnh báo chứ không tự động điều khiển thiết bị.
- Thời gian xử lý API là `51.62 ms`.

### 3.5. Hình ảnh demo trong project

Ảnh demo dashboard/API:

![Demo 1](anhdemo1.png)

![Demo 2](anhdemo2.png)

![Demo 3](anhdemo3.png)

### 3.6. Nhận xét sau demo

Hệ thống đã hoàn thành được luồng từ dữ liệu cảm biến đến phát hiện bất thường và sinh event. Điểm mạnh là pipeline rõ ràng, có threshold, có event layer và có API deploy. Điểm cần cải thiện là precision còn thấp, dẫn đến nhiều false positive. Nếu áp dụng thực tế, có thể cải thiện bằng cách tinh chỉnh feature, threshold, mô hình, hoặc bổ sung luật nghiệp vụ theo từng thiết bị.

## 4. Kết luận

Bài lab đã xây dựng được một hệ thống AIoT anomaly detection hoàn chỉnh ở mức demo. Hệ thống gồm dữ liệu chuỗi thời gian, feature engineering, mô hình Isolation Forest, đánh giá bằng metric, chuyển đổi kết quả thành event intelligence và triển khai qua FastAPI.

Kết quả quan trọng nhất là hiểu rằng `anomaly_score` chưa phải quyết định cuối cùng. Trong hệ thống AIoT, kết quả mô hình cần được đưa qua tầng event, severity và safety rule trước khi tạo cảnh báo hoặc hành động vận hành.

## 5. Hướng dẫn mở file Markdown báo cáo

File báo cáo của bài nằm tại:

```text
BAOCAO.md
```

Markdown là định dạng văn bản có thể chứa tiêu đề, bảng, code block và ảnh. Trong báo cáo này, các ảnh được nhúng bằng đường dẫn tương đối, ví dụ:

```markdown
![Demo 1](anhdemo1.png)
![Detected anomaly](detected_anomaly.png)
```

Vì ảnh nằm cùng project nên khi mở `BAOCAO.md` trong VS Code, GitHub hoặc trình xem Markdown, ảnh sẽ hiển thị trực tiếp.

### 5.1. Mở file Markdown trong VS Code

Mở project bằng VS Code, sau đó mở file:

```text
BAOCAO.md
```

Bấm tổ hợp phím:

```text
Ctrl + Shift + V
```

để xem bản preview của báo cáo.

### 5.2. Xuất Markdown sang PDF

Nếu cần nộp báo cáo dạng PDF, có thể dùng extension **Markdown PDF** trong VS Code:

1. Cài extension `Markdown PDF`.
2. Mở file `BAOCAO.md`.
3. Nhấn chuột phải trong file.
4. Chọn `Markdown PDF: Export (pdf)`.

Sau khi xuất, file PDF sẽ giữ lại tiêu đề, bảng, code block và các ảnh demo trong project.

### 5.3. Ý nghĩa của file Markdown trong project

File `BAOCAO.md` dùng để tổng hợp toàn bộ kết quả bài lab:

- Phân tích hệ thống anomaly detection.
- Mô tả quá trình chạy Jupyter Notebook.
- Ghi lại kết quả train/test model.
- Trình bày demo API và dashboard.
- Nhúng ảnh minh họa có sẵn trong project.

Nhờ dùng Markdown, báo cáo dễ chỉnh sửa, dễ đọc trên GitHub/VS Code và có thể xuất sang PDF khi cần nộp.
