// TỆP SINH TỰ ĐỘNG — sửa shared/catalog rồi chạy npm run gen:catalog
// Nguồn: shared/catalog/version.json (phiên bản 4, 2026-12-20). Không sửa tay.
// ESM thuần cho 3D (outputs/hcmc-poc), không bundler.

const __freeze = value => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) __freeze(value[key]);
  }
  return value;
};

export const CATALOG_VERSION = 4;
export const CATALOG_UPDATED_AT = "2026-12-20";
export const JUNCTION_NAME_SEPARATOR = "×";
export const CLUSTERS = __freeze([
  {
    "id": "HX-C1",
    "name": "Ngã tư Hàng Xanh",
    "offsetS": 0,
    "junctionIds": [
      "HX-01",
      "HX-05"
    ]
  },
  {
    "id": "HX-C2",
    "name": "Nguyễn Gia Trí × Điện Biên Phủ",
    "offsetS": 8,
    "junctionIds": [
      "HX-02"
    ]
  },
  {
    "id": "HX-C3",
    "name": "Bạch Đằng × Đinh Bộ Lĩnh",
    "offsetS": 16,
    "junctionIds": [
      "HX-03"
    ]
  },
  {
    "id": "HX-C4",
    "name": "Bạch Đằng × Xô Viết Nghệ Tĩnh",
    "offsetS": 24,
    "junctionIds": [
      "HX-04"
    ]
  },
  {
    "id": "HX-C5",
    "name": "Hàng Xanh × Xô Viết Nghệ Tĩnh",
    "offsetS": 32,
    "junctionIds": [
      "HX-06"
    ]
  },
  {
    "id": "Bac-01",
    "name": "Phan Đăng Lưu × Lê Quang Định",
    "offsetS": 40,
    "junctionIds": [
      "BC-01",
      "BC-02"
    ]
  },
  {
    "id": "Bac-02",
    "name": "Ung Văn Khiêm × Nguyễn Gia Trí",
    "offsetS": 48,
    "junctionIds": [
      "BC-03"
    ]
  },
  {
    "id": "Bac-03",
    "name": "Ung Văn Khiêm × Nguyễn Văn Thương",
    "offsetS": 56,
    "junctionIds": [
      "BC-04"
    ]
  },
  {
    "id": "Bac-04",
    "name": "Điện Biên Phủ × Nguyễn Văn Thương",
    "offsetS": 64,
    "junctionIds": [
      "BC-05"
    ]
  },
  {
    "id": "Bac-05",
    "name": "Điện Biên Phủ × Nguyễn Hữu Cảnh",
    "offsetS": 72,
    "junctionIds": [
      "BC-06"
    ]
  }
]);
export const JUNCTIONS = __freeze([
  {
    "id": "HX-01",
    "name": "Cầu vượt Hàng Xanh × Điện Biên Phủ",
    "shortName": "Ngã tư Hàng Xanh",
    "prefix": "HX",
    "osmId": 366390689,
    "x": -251,
    "z": -2440,
    "clusterId": "HX-C1",
    "cameraIds": [
      "CAM-HX-001",
      "CAM-HX-003"
    ],
    "hasVms": false,
    "restrictedLeftTurn": false,
    "signal": {
      "groupAxisDeg": 160.4,
      "offsetS": 0
    }
  },
  {
    "id": "HX-02",
    "name": "Nguyễn Gia Trí × Điện Biên Phủ",
    "shortName": "Nguyễn Gia Trí × Điện Biên Phủ",
    "prefix": "HX",
    "osmId": 366440827,
    "x": 395,
    "z": -2427,
    "clusterId": "HX-C2",
    "cameraIds": [
      "CAM-HX-005",
      "CAM-HX-006"
    ],
    "hasVms": false,
    "restrictedLeftTurn": false,
    "signal": {
      "groupAxisDeg": 17.6,
      "offsetS": 8
    }
  },
  {
    "id": "HX-03",
    "name": "Bạch Đằng × Đinh Bộ Lĩnh",
    "shortName": "Bạch Đằng × Đinh Bộ Lĩnh",
    "prefix": "HX",
    "osmId": 10118771782,
    "x": -232,
    "z": -2657,
    "clusterId": "HX-C3",
    "cameraIds": [
      "CAM-HX-007",
      "CAM-HX-008"
    ],
    "hasVms": false,
    "restrictedLeftTurn": false,
    "signal": {
      "groupAxisDeg": 4.3,
      "offsetS": 16
    }
  },
  {
    "id": "HX-04",
    "name": "Bạch Đằng × Xô Viết Nghệ Tĩnh",
    "shortName": "Bạch Đằng × Xô Viết Nghệ Tĩnh",
    "prefix": "HX",
    "osmId": 12437015526,
    "x": -11,
    "z": -2634,
    "clusterId": "HX-C4",
    "cameraIds": [
      "CAM-HX-009"
    ],
    "hasVms": false,
    "restrictedLeftTurn": true,
    "signal": {
      "groupAxisDeg": 93.4,
      "offsetS": 24
    }
  },
  {
    "id": "HX-05",
    "name": "Đinh Bộ Lĩnh × Điện Biên Phủ",
    "shortName": "Ngã tư Hàng Xanh",
    "prefix": "HX",
    "osmId": 701671562,
    "x": -242,
    "z": -2465,
    "clusterId": "HX-C1",
    "cameraIds": [
      "CAM-HX-010"
    ],
    "hasVms": false,
    "restrictedLeftTurn": false,
    "signal": {
      "groupAxisDeg": 162.9,
      "offsetS": 0
    }
  },
  {
    "id": "HX-06",
    "name": "Ngã tư Hàng Xanh × Xô Viết Nghệ Tĩnh",
    "shortName": "Hàng Xanh × Xô Viết Nghệ Tĩnh",
    "prefix": "HX",
    "osmId": 1497276515,
    "x": -14,
    "z": -2453,
    "clusterId": "HX-C5",
    "cameraIds": [
      "CAM-HX-002",
      "CAM-HX-004"
    ],
    "hasVms": false,
    "restrictedLeftTurn": false,
    "signal": {
      "groupAxisDeg": 171.4,
      "offsetS": 32
    }
  },
  {
    "id": "BC-01",
    "name": "Phan Đăng Lưu × Lê Quang Định",
    "shortName": "Phan Đăng Lưu × Lê Quang Định",
    "prefix": "BC",
    "osmId": 12310895540,
    "x": -1423,
    "z": -2621,
    "clusterId": "Bac-01",
    "cameraIds": [
      "CAM-BC-001"
    ],
    "hasVms": false,
    "restrictedLeftTurn": false,
    "signal": {
      "groupAxisDeg": 154.9,
      "offsetS": 40
    }
  },
  {
    "id": "BC-02",
    "name": "Phan Đăng Lưu × Lê Quang Định",
    "shortName": "Phan Đăng Lưu × Lê Quang Định",
    "prefix": "BC",
    "osmId": 2351201590,
    "x": -1414,
    "z": -2625,
    "clusterId": "Bac-01",
    "cameraIds": [],
    "hasVms": false,
    "restrictedLeftTurn": false,
    "signal": {
      "groupAxisDeg": 156.4,
      "offsetS": 40
    }
  },
  {
    "id": "BC-03",
    "name": "Ung Văn Khiêm × Nguyễn Gia Trí",
    "shortName": "Ung Văn Khiêm × Nguyễn Gia Trí",
    "prefix": "BC",
    "osmId": 366376129,
    "x": 532,
    "z": -3165,
    "clusterId": "Bac-02",
    "cameraIds": [
      "CAM-BC-002"
    ],
    "hasVms": false,
    "restrictedLeftTurn": false,
    "signal": {
      "groupAxisDeg": 15.7,
      "offsetS": 48
    }
  },
  {
    "id": "BC-04",
    "name": "Ung Văn Khiêm × Nguyễn Văn Thương",
    "shortName": "Ung Văn Khiêm × Nguyễn Văn Thương",
    "prefix": "BC",
    "osmId": 366416151,
    "x": 1116,
    "z": -2731,
    "clusterId": "Bac-03",
    "cameraIds": [
      "CAM-BC-003"
    ],
    "hasVms": false,
    "restrictedLeftTurn": false,
    "signal": {
      "groupAxisDeg": 58.5,
      "offsetS": 56
    }
  },
  {
    "id": "BC-05",
    "name": "Điện Biên Phủ × Nguyễn Văn Thương",
    "shortName": "Điện Biên Phủ × Nguyễn Văn Thương",
    "prefix": "BC",
    "osmId": 7975327079,
    "x": 706,
    "z": -2303,
    "clusterId": "Bac-04",
    "cameraIds": [
      "CAM-BC-004"
    ],
    "hasVms": false,
    "restrictedLeftTurn": false,
    "signal": {
      "groupAxisDeg": 26.8,
      "offsetS": 64
    }
  },
  {
    "id": "BC-06",
    "name": "Điện Biên Phủ × Nguyễn Hữu Cảnh",
    "shortName": "Điện Biên Phủ × Nguyễn Hữu Cảnh",
    "prefix": "BC",
    "osmId": 2028465981,
    "x": 935,
    "z": -2112,
    "clusterId": "Bac-05",
    "cameraIds": [
      "CAM-BC-005"
    ],
    "hasVms": false,
    "restrictedLeftTurn": false,
    "signal": {
      "groupAxisDeg": 24.2,
      "offsetS": 72
    }
  }
]);
export const RESTRICTED_NODE_IDS = __freeze([
  "HX-04"
]);
export const SIGNAL_PLAN_32 = __freeze([
  {
    "node_id": "HX-01",
    "osm_id": 366390689,
    "group_axis_deg": 160.4,
    "offset_s": 0,
    "name": "Ngã tư Hàng Xanh"
  },
  {
    "node_id": "HX-02",
    "osm_id": 366440827,
    "group_axis_deg": 17.6,
    "offset_s": 8,
    "name": "Nguyễn Gia Trí × Điện Biên Phủ"
  },
  {
    "node_id": "HX-03",
    "osm_id": 10118771782,
    "group_axis_deg": 4.3,
    "offset_s": 16,
    "name": "Bạch Đằng × Đinh Bộ Lĩnh"
  },
  {
    "node_id": "HX-04",
    "osm_id": 12437015526,
    "group_axis_deg": 93.4,
    "offset_s": 24,
    "name": "Bạch Đằng × Xô Viết Nghệ Tĩnh"
  },
  {
    "node_id": "HX-05",
    "osm_id": 701671562,
    "group_axis_deg": 162.9,
    "offset_s": 0,
    "name": "Ngã tư Hàng Xanh"
  },
  {
    "node_id": "HX-06",
    "osm_id": 1497276515,
    "group_axis_deg": 171.4,
    "offset_s": 32,
    "name": "Hàng Xanh × Xô Viết Nghệ Tĩnh"
  },
  {
    "node_id": "BC-01",
    "osm_id": 12310895540,
    "group_axis_deg": 154.9,
    "offset_s": 40,
    "name": "Phan Đăng Lưu × Lê Quang Định"
  },
  {
    "node_id": "BC-02",
    "osm_id": 2351201590,
    "group_axis_deg": 156.4,
    "offset_s": 40,
    "name": "Phan Đăng Lưu × Lê Quang Định"
  },
  {
    "node_id": "BC-03",
    "osm_id": 366376129,
    "group_axis_deg": 15.7,
    "offset_s": 48,
    "name": "Ung Văn Khiêm × Nguyễn Gia Trí"
  },
  {
    "node_id": "BC-04",
    "osm_id": 366416151,
    "group_axis_deg": 58.5,
    "offset_s": 56,
    "name": "Ung Văn Khiêm × Nguyễn Văn Thương"
  },
  {
    "node_id": "BC-05",
    "osm_id": 7975327079,
    "group_axis_deg": 26.8,
    "offset_s": 64,
    "name": "Điện Biên Phủ × Nguyễn Văn Thương"
  },
  {
    "node_id": "BC-06",
    "osm_id": 2028465981,
    "group_axis_deg": 24.2,
    "offset_s": 72,
    "name": "Điện Biên Phủ × Nguyễn Hữu Cảnh"
  }
]);
export const CAMERAS = __freeze([
  {
    "camera_id": "CAM-HX-001",
    "junction_id": "HX-01",
    "x": -223,
    "z": -2461,
    "height_m": 11,
    "yaw_deg": 143.1,
    "pitch_deg": -26,
    "fov_deg": 68,
    "range_m": 80,
    "label": "Cầu vượt Hàng Xanh × Điện Biên Phủ · hướng Điện Biên Phủ"
  },
  {
    "camera_id": "CAM-HX-002",
    "junction_id": "HX-06",
    "x": -21,
    "z": -2429,
    "height_m": 11,
    "yaw_deg": 286.3,
    "pitch_deg": -26,
    "fov_deg": 68,
    "range_m": 80,
    "label": "Ngã tư Hàng Xanh × Xô Viết Nghệ Tĩnh · hướng Xô Viết Nghệ Tĩnh"
  },
  {
    "camera_id": "CAM-HX-003",
    "junction_id": "HX-01",
    "x": -280,
    "z": -2419,
    "height_m": 11,
    "yaw_deg": 324.1,
    "pitch_deg": -26,
    "fov_deg": 68,
    "range_m": 80,
    "label": "Cầu vượt Hàng Xanh × Điện Biên Phủ · hướng về cầu Thủ Thiêm"
  },
  {
    "camera_id": "CAM-HX-004",
    "junction_id": "HX-06",
    "x": -35,
    "z": -2472,
    "height_m": 11,
    "yaw_deg": 42.1,
    "pitch_deg": -26,
    "fov_deg": 68,
    "range_m": 80,
    "label": "Ngã tư Hàng Xanh × Xô Viết Nghệ Tĩnh · hướng ra phía Nam đường Hàng Xanh"
  },
  {
    "camera_id": "CAM-HX-005",
    "junction_id": "HX-02",
    "x": 420,
    "z": -2443,
    "height_m": 11,
    "yaw_deg": 147.4,
    "pitch_deg": -26,
    "fov_deg": 68,
    "range_m": 80,
    "label": "Nguyễn Gia Trí × Điện Biên Phủ · hướng về ngã ba Nguyễn Gia Trí"
  },
  {
    "camera_id": "CAM-HX-006",
    "junction_id": "HX-02",
    "x": 371,
    "z": -2409,
    "height_m": 11,
    "yaw_deg": 323.1,
    "pitch_deg": -26,
    "fov_deg": 68,
    "range_m": 80,
    "label": "Nguyễn Gia Trí × Điện Biên Phủ · hướng về phía cầu Sài Gòn"
  },
  {
    "camera_id": "CAM-HX-007",
    "junction_id": "HX-03",
    "x": -211,
    "z": -2676,
    "height_m": 11,
    "yaw_deg": 137.9,
    "pitch_deg": -26,
    "fov_deg": 68,
    "range_m": 80,
    "label": "Bạch Đằng × Đinh Bộ Lĩnh · hướng về Bạch Đằng phía Bắc"
  },
  {
    "camera_id": "CAM-HX-008",
    "junction_id": "HX-03",
    "x": -252,
    "z": -2638,
    "height_m": 11,
    "yaw_deg": 316.5,
    "pitch_deg": -26,
    "fov_deg": 68,
    "range_m": 80,
    "label": "Bạch Đằng × Đinh Bộ Lĩnh · hướng về Đinh Bộ Lĩnh"
  },
  {
    "camera_id": "CAM-HX-009",
    "junction_id": "HX-04",
    "x": 8,
    "z": -2651,
    "height_m": 11,
    "yaw_deg": 138.2,
    "pitch_deg": -26,
    "fov_deg": 68,
    "range_m": 80,
    "label": "Bạch Đằng × Xô Viết Nghệ Tĩnh · hướng về Xô Viết Nghệ Tĩnh"
  },
  {
    "camera_id": "CAM-HX-010",
    "junction_id": "HX-05",
    "x": -261,
    "z": -2481,
    "height_m": 11,
    "yaw_deg": 40.1,
    "pitch_deg": -26,
    "fov_deg": 68,
    "range_m": 80,
    "label": "Đinh Bộ Lĩnh × Điện Biên Phủ · hướng về Điện Biên Phủ phía Nam"
  },
  {
    "camera_id": "CAM-BC-001",
    "junction_id": "BC-01",
    "x": -1450,
    "z": -2608,
    "height_m": 11,
    "yaw_deg": 334.3,
    "pitch_deg": -26,
    "fov_deg": 68,
    "range_m": 80,
    "label": "Phan Đăng Lưu × Lê Quang Định · hướng vào nút giao"
  },
  {
    "camera_id": "CAM-BC-002",
    "junction_id": "BC-03",
    "x": 561,
    "z": -3157,
    "height_m": 11,
    "yaw_deg": 195.4,
    "pitch_deg": -26,
    "fov_deg": 68,
    "range_m": 80,
    "label": "Ung Văn Khiêm × Nguyễn Gia Trí · hướng vào nút giao"
  },
  {
    "camera_id": "CAM-BC-003",
    "junction_id": "BC-04",
    "x": 1131,
    "z": -2706,
    "height_m": 11,
    "yaw_deg": 239,
    "pitch_deg": -26,
    "fov_deg": 68,
    "range_m": 80,
    "label": "Ung Văn Khiêm × Nguyễn Văn Thương · hướng vào nút giao"
  },
  {
    "camera_id": "CAM-BC-004",
    "junction_id": "BC-05",
    "x": 732,
    "z": -2290,
    "height_m": 11,
    "yaw_deg": 206.6,
    "pitch_deg": -26,
    "fov_deg": 68,
    "range_m": 80,
    "label": "Điện Biên Phủ × Nguyễn Văn Thương · hướng vào nút giao"
  },
  {
    "camera_id": "CAM-BC-005",
    "junction_id": "BC-06",
    "x": 963,
    "z": -2100,
    "height_m": 11,
    "yaw_deg": 203.2,
    "pitch_deg": -26,
    "fov_deg": 68,
    "range_m": 80,
    "label": "Điện Biên Phủ × Nguyễn Hữu Cảnh · hướng vào nút giao"
  }
]);
export const CAMERAS_32 = __freeze([
  {
    "camera_id": "CAM-HX-001",
    "junction_id": "HX-01",
    "x": -223,
    "z": -2461,
    "height_m": 11,
    "yaw_deg": 143.1,
    "pitch_deg": -26,
    "fov_deg": 68,
    "range_m": 80,
    "label": "Cầu vượt Hàng Xanh × Điện Biên Phủ · hướng Điện Biên Phủ",
    "node_id": "HX-01"
  },
  {
    "camera_id": "CAM-HX-002",
    "junction_id": "HX-06",
    "x": -21,
    "z": -2429,
    "height_m": 11,
    "yaw_deg": 286.3,
    "pitch_deg": -26,
    "fov_deg": 68,
    "range_m": 80,
    "label": "Ngã tư Hàng Xanh × Xô Viết Nghệ Tĩnh · hướng Xô Viết Nghệ Tĩnh",
    "node_id": "HX-06"
  },
  {
    "camera_id": "CAM-HX-003",
    "junction_id": "HX-01",
    "x": -280,
    "z": -2419,
    "height_m": 11,
    "yaw_deg": 324.1,
    "pitch_deg": -26,
    "fov_deg": 68,
    "range_m": 80,
    "label": "Cầu vượt Hàng Xanh × Điện Biên Phủ · hướng về cầu Thủ Thiêm",
    "node_id": "HX-01"
  },
  {
    "camera_id": "CAM-HX-004",
    "junction_id": "HX-06",
    "x": -35,
    "z": -2472,
    "height_m": 11,
    "yaw_deg": 42.1,
    "pitch_deg": -26,
    "fov_deg": 68,
    "range_m": 80,
    "label": "Ngã tư Hàng Xanh × Xô Viết Nghệ Tĩnh · hướng ra phía Nam đường Hàng Xanh",
    "node_id": "HX-06"
  },
  {
    "camera_id": "CAM-HX-005",
    "junction_id": "HX-02",
    "x": 420,
    "z": -2443,
    "height_m": 11,
    "yaw_deg": 147.4,
    "pitch_deg": -26,
    "fov_deg": 68,
    "range_m": 80,
    "label": "Nguyễn Gia Trí × Điện Biên Phủ · hướng về ngã ba Nguyễn Gia Trí",
    "node_id": "HX-02"
  },
  {
    "camera_id": "CAM-HX-006",
    "junction_id": "HX-02",
    "x": 371,
    "z": -2409,
    "height_m": 11,
    "yaw_deg": 323.1,
    "pitch_deg": -26,
    "fov_deg": 68,
    "range_m": 80,
    "label": "Nguyễn Gia Trí × Điện Biên Phủ · hướng về phía cầu Sài Gòn",
    "node_id": "HX-02"
  },
  {
    "camera_id": "CAM-HX-007",
    "junction_id": "HX-03",
    "x": -211,
    "z": -2676,
    "height_m": 11,
    "yaw_deg": 137.9,
    "pitch_deg": -26,
    "fov_deg": 68,
    "range_m": 80,
    "label": "Bạch Đằng × Đinh Bộ Lĩnh · hướng về Bạch Đằng phía Bắc",
    "node_id": "HX-03"
  },
  {
    "camera_id": "CAM-HX-008",
    "junction_id": "HX-03",
    "x": -252,
    "z": -2638,
    "height_m": 11,
    "yaw_deg": 316.5,
    "pitch_deg": -26,
    "fov_deg": 68,
    "range_m": 80,
    "label": "Bạch Đằng × Đinh Bộ Lĩnh · hướng về Đinh Bộ Lĩnh",
    "node_id": "HX-03"
  },
  {
    "camera_id": "CAM-HX-009",
    "junction_id": "HX-04",
    "x": 8,
    "z": -2651,
    "height_m": 11,
    "yaw_deg": 138.2,
    "pitch_deg": -26,
    "fov_deg": 68,
    "range_m": 80,
    "label": "Bạch Đằng × Xô Viết Nghệ Tĩnh · hướng về Xô Viết Nghệ Tĩnh",
    "node_id": "HX-04"
  },
  {
    "camera_id": "CAM-HX-010",
    "junction_id": "HX-05",
    "x": -261,
    "z": -2481,
    "height_m": 11,
    "yaw_deg": 40.1,
    "pitch_deg": -26,
    "fov_deg": 68,
    "range_m": 80,
    "label": "Đinh Bộ Lĩnh × Điện Biên Phủ · hướng về Điện Biên Phủ phía Nam",
    "node_id": "HX-05"
  },
  {
    "camera_id": "CAM-BC-001",
    "junction_id": "BC-01",
    "x": -1450,
    "z": -2608,
    "height_m": 11,
    "yaw_deg": 334.3,
    "pitch_deg": -26,
    "fov_deg": 68,
    "range_m": 80,
    "label": "Phan Đăng Lưu × Lê Quang Định · hướng vào nút giao",
    "node_id": "BC-01"
  },
  {
    "camera_id": "CAM-BC-002",
    "junction_id": "BC-03",
    "x": 561,
    "z": -3157,
    "height_m": 11,
    "yaw_deg": 195.4,
    "pitch_deg": -26,
    "fov_deg": 68,
    "range_m": 80,
    "label": "Ung Văn Khiêm × Nguyễn Gia Trí · hướng vào nút giao",
    "node_id": "BC-03"
  },
  {
    "camera_id": "CAM-BC-003",
    "junction_id": "BC-04",
    "x": 1131,
    "z": -2706,
    "height_m": 11,
    "yaw_deg": 239,
    "pitch_deg": -26,
    "fov_deg": 68,
    "range_m": 80,
    "label": "Ung Văn Khiêm × Nguyễn Văn Thương · hướng vào nút giao",
    "node_id": "BC-04"
  },
  {
    "camera_id": "CAM-BC-004",
    "junction_id": "BC-05",
    "x": 732,
    "z": -2290,
    "height_m": 11,
    "yaw_deg": 206.6,
    "pitch_deg": -26,
    "fov_deg": 68,
    "range_m": 80,
    "label": "Điện Biên Phủ × Nguyễn Văn Thương · hướng vào nút giao",
    "node_id": "BC-05"
  },
  {
    "camera_id": "CAM-BC-005",
    "junction_id": "BC-06",
    "x": 963,
    "z": -2100,
    "height_m": 11,
    "yaw_deg": 203.2,
    "pitch_deg": -26,
    "fov_deg": 68,
    "range_m": 80,
    "label": "Điện Biên Phủ × Nguyễn Hữu Cảnh · hướng vào nút giao",
    "node_id": "BC-06"
  }
]);
export const NODE_MAP_32 = __freeze([
  {
    "node_id": "HX-01",
    "osm_id": 366390689,
    "label": "Cầu vượt Hàng Xanh × Điện Biên Phủ",
    "prefix": "HX",
    "x": -251,
    "z": -2440,
    "cluster_id": "HX-C1",
    "camera_id": "CAM-HX-001",
    "has_vms": false
  },
  {
    "node_id": "HX-02",
    "osm_id": 366440827,
    "label": "Nguyễn Gia Trí × Điện Biên Phủ",
    "prefix": "HX",
    "x": 395,
    "z": -2427,
    "cluster_id": "HX-C2",
    "camera_id": "CAM-HX-005",
    "has_vms": false
  },
  {
    "node_id": "HX-03",
    "osm_id": 10118771782,
    "label": "Bạch Đằng × Đinh Bộ Lĩnh",
    "prefix": "HX",
    "x": -232,
    "z": -2657,
    "cluster_id": "HX-C3",
    "camera_id": "CAM-HX-007",
    "has_vms": false
  },
  {
    "node_id": "HX-04",
    "osm_id": 12437015526,
    "label": "Bạch Đằng × Xô Viết Nghệ Tĩnh",
    "prefix": "HX",
    "x": -11,
    "z": -2634,
    "cluster_id": "HX-C4",
    "camera_id": "CAM-HX-009",
    "has_vms": false
  },
  {
    "node_id": "HX-05",
    "osm_id": 701671562,
    "label": "Đinh Bộ Lĩnh × Điện Biên Phủ",
    "prefix": "HX",
    "x": -242,
    "z": -2465,
    "cluster_id": "HX-C1",
    "camera_id": "CAM-HX-010",
    "has_vms": false
  },
  {
    "node_id": "HX-06",
    "osm_id": 1497276515,
    "label": "Ngã tư Hàng Xanh × Xô Viết Nghệ Tĩnh",
    "prefix": "HX",
    "x": -14,
    "z": -2453,
    "cluster_id": "HX-C5",
    "camera_id": "CAM-HX-002",
    "has_vms": false
  },
  {
    "node_id": "BC-01",
    "osm_id": 12310895540,
    "label": "Phan Đăng Lưu × Lê Quang Định",
    "prefix": "BC",
    "x": -1423,
    "z": -2621,
    "cluster_id": "Bac-01",
    "camera_id": "CAM-BC-001",
    "has_vms": false
  },
  {
    "node_id": "BC-02",
    "osm_id": 2351201590,
    "label": "Phan Đăng Lưu × Lê Quang Định",
    "prefix": "BC",
    "x": -1414,
    "z": -2625,
    "cluster_id": "Bac-01",
    "camera_id": null,
    "has_vms": false
  },
  {
    "node_id": "BC-03",
    "osm_id": 366376129,
    "label": "Ung Văn Khiêm × Nguyễn Gia Trí",
    "prefix": "BC",
    "x": 532,
    "z": -3165,
    "cluster_id": "Bac-02",
    "camera_id": "CAM-BC-002",
    "has_vms": false
  },
  {
    "node_id": "BC-04",
    "osm_id": 366416151,
    "label": "Ung Văn Khiêm × Nguyễn Văn Thương",
    "prefix": "BC",
    "x": 1116,
    "z": -2731,
    "cluster_id": "Bac-03",
    "camera_id": "CAM-BC-003",
    "has_vms": false
  },
  {
    "node_id": "BC-05",
    "osm_id": 7975327079,
    "label": "Điện Biên Phủ × Nguyễn Văn Thương",
    "prefix": "BC",
    "x": 706,
    "z": -2303,
    "cluster_id": "Bac-04",
    "camera_id": "CAM-BC-004",
    "has_vms": false
  },
  {
    "node_id": "BC-06",
    "osm_id": 2028465981,
    "label": "Điện Biên Phủ × Nguyễn Hữu Cảnh",
    "prefix": "BC",
    "x": 935,
    "z": -2112,
    "cluster_id": "Bac-05",
    "camera_id": "CAM-BC-005",
    "has_vms": false
  }
]);
export const VIOLATION_CODES = __freeze([
  "RED-LIGHT",
  "WRONG-WAY",
  "LANE",
  "SPEED",
  "PARK",
  "WRONG-TURN",
  "NO-HELMET",
  "OVERLOAD",
  "PHONE",
  "NO-SEATBELT",
  "STOP-LINE",
  "NO-PRIORITY"
]);
export const VIOLATION_LABELS = __freeze({
  "RED-LIGHT": "Không chấp hành hiệu lệnh của đèn tín hiệu giao thông",
  "WRONG-WAY": "Đi ngược chiều đường một chiều",
  "LANE": "Đi không đúng phần đường, làn đường",
  "SPEED": "Chạy quá tốc độ quy định",
  "PARK": "Dừng, đỗ xe trái quy định",
  "WRONG-TURN": "Rẽ, quay đầu nơi có biển cấm",
  "NO-HELMET": "Không đội mũ bảo hiểm khi điều khiển xe máy",
  "OVERLOAD": "Chở quá số người quy định",
  "PHONE": "Sử dụng điện thoại khi đang lái xe",
  "NO-SEATBELT": "Không thắt dây đai an toàn khi lái xe",
  "STOP-LINE": "Không chấp hành vạch kẻ đường (dừng quá vạch)",
  "NO-PRIORITY": "Không nhường đường cho xe ưu tiên"
});
export const VIOLATION_LABEL_FALLBACK = "Vi phạm giao thông khác";
export const VIOLATION_GROUPS = __freeze({
  "signal": [
    "RED-LIGHT",
    "STOP-LINE"
  ],
  "agent": [
    "WRONG-WAY"
  ],
  "behavior": [
    "LANE",
    "SPEED",
    "PARK",
    "WRONG-TURN"
  ],
  "trait": [
    "NO-HELMET",
    "OVERLOAD",
    "PHONE",
    "NO-SEATBELT"
  ],
  "priority": [
    "NO-PRIORITY"
  ]
});
export const VIOLATION_BEHAVIOR_CODES = __freeze([
  "LANE",
  "SPEED",
  "PARK",
  "WRONG-TURN"
]);
export const VIOLATION_TRAIT_CODES = __freeze([
  "NO-HELMET",
  "OVERLOAD",
  "PHONE",
  "NO-SEATBELT"
]);
export const VIOLATION_AGENT_CODES = __freeze([
  "WRONG-WAY"
]);
export const PENALTY_UNVERIFIED = __freeze({
  "vnd_min": null,
  "vnd_max": null,
  "license_deduction_points": null,
  "source": "chưa đối chiếu điều, khoản, điểm (cần xác minh)",
  "verified": false
});
export const PENALTY_RULES = __freeze({
  "RED-LIGHT": {
    "car": {
      "vnd_min": 18000000,
      "vnd_max": 20000000,
      "license_deduction_points": 4,
      "source": "NĐ 168/2024 · Điều 6 · khoản 9 · điểm b",
      "verified": true
    },
    "motorbike": {
      "vnd_min": 4000000,
      "vnd_max": 6000000,
      "license_deduction_points": 4,
      "source": "NĐ 168/2024 · Điều 7 · khoản 7 · điểm c",
      "verified": true
    }
  },
  "WRONG-WAY": {
    "car": {
      "vnd_min": 18000000,
      "vnd_max": 20000000,
      "license_deduction_points": 4,
      "source": "NĐ 168/2024 · Điều 6 · khoản 9 · điểm d",
      "verified": true
    },
    "motorbike": {
      "vnd_min": 4000000,
      "vnd_max": 6000000,
      "license_deduction_points": 2,
      "source": "NĐ 168/2024 · Điều 7 · khoản 7 · điểm a; khoản 13 · điểm a",
      "verified": true
    }
  },
  "LANE": {
    "car": {
      "vnd_min": null,
      "vnd_max": null,
      "license_deduction_points": null,
      "source": "chưa đối chiếu điều, khoản, điểm (cần xác minh)",
      "verified": false
    },
    "motorbike": {
      "vnd_min": 600000,
      "vnd_max": 800000,
      "license_deduction_points": 0,
      "source": "NĐ 168/2024 · Điều 7 · khoản 3 · điểm d",
      "verified": true
    }
  },
  "SPEED": {
    "car": {
      "tiers": [
        {
          "min_excess_kmh": 35,
          "exclusive": true,
          "vnd_min": 12000000,
          "vnd_max": 14000000,
          "license_deduction_points": 6,
          "source": "NĐ 168/2024 · Điều 6 · khoản 7 · điểm a",
          "verified": true
        },
        {
          "min_excess_kmh": 20,
          "exclusive": true,
          "vnd_min": 6000000,
          "vnd_max": 8000000,
          "license_deduction_points": 4,
          "source": "NĐ 168/2024 · Điều 6 · khoản 6 · điểm a",
          "verified": true
        },
        {
          "min_excess_kmh": 10,
          "exclusive": false,
          "vnd_min": 4000000,
          "vnd_max": 6000000,
          "license_deduction_points": 2,
          "source": "NĐ 168/2024 · Điều 6 · khoản 5 · điểm đ",
          "verified": true
        },
        {
          "min_excess_kmh": null,
          "exclusive": false,
          "vnd_min": 800000,
          "vnd_max": 1000000,
          "license_deduction_points": 0,
          "source": "NĐ 168/2024 · Điều 6 · khoản 3 · điểm a",
          "verified": true
        }
      ]
    },
    "motorbike": {
      "tiers": [
        {
          "min_excess_kmh": 20,
          "exclusive": true,
          "vnd_min": 6000000,
          "vnd_max": 8000000,
          "license_deduction_points": null,
          "source": "NĐ 168/2024 · Điều 7 · khoản 8 · điểm a",
          "verified": false
        },
        {
          "min_excess_kmh": null,
          "exclusive": false,
          "vnd_min": 800000,
          "vnd_max": 1000000,
          "license_deduction_points": null,
          "source": "NĐ 168/2024 · Điều 7 · khoản 4 · điểm a",
          "verified": false
        }
      ]
    }
  },
  "PARK": {
    "car": {
      "vnd_min": 4000000,
      "vnd_max": 6000000,
      "license_deduction_points": 2,
      "source": "NĐ 168/2024 · Điều 6 · khoản 5 · điểm k",
      "verified": true
    },
    "motorbike": {
      "vnd_min": 400000,
      "vnd_max": 600000,
      "license_deduction_points": null,
      "source": "NĐ 168/2024 · Điều 7 · khoản 3 (chưa chốt điểm)",
      "verified": false
    }
  },
  "WRONG-TURN": {
    "car": {
      "vnd_min": 2000000,
      "vnd_max": 3000000,
      "license_deduction_points": 2,
      "source": "NĐ 168/2024 · Điều 6 · khoản 4 · điểm i, điểm k",
      "verified": true
    },
    "motorbike": {
      "vnd_min": 200000,
      "vnd_max": 400000,
      "license_deduction_points": 0,
      "source": "NĐ 168/2024 · Điều 7 · khoản 1 · điểm k",
      "verified": true
    }
  },
  "NO-HELMET": {
    "car": {
      "vnd_min": null,
      "vnd_max": null,
      "license_deduction_points": null,
      "source": "chưa đối chiếu điều, khoản, điểm (cần xác minh)",
      "verified": false
    },
    "motorbike": {
      "vnd_min": 400000,
      "vnd_max": 600000,
      "license_deduction_points": 0,
      "source": "NĐ 168/2024 · Điều 7 · khoản 2 · điểm h, điểm i",
      "verified": true
    }
  },
  "OVERLOAD": {
    "car": {
      "vnd_min": null,
      "vnd_max": null,
      "license_deduction_points": null,
      "source": "chưa đối chiếu điều, khoản, điểm (cần xác minh)",
      "verified": false
    },
    "motorbike": {
      "vnd_min": null,
      "vnd_max": null,
      "license_deduction_points": null,
      "source": "chưa đối chiếu điều, khoản, điểm (cần xác minh)",
      "verified": false
    }
  },
  "PHONE": {
    "car": {
      "vnd_min": 4000000,
      "vnd_max": 6000000,
      "license_deduction_points": 4,
      "source": "NĐ 168/2024 · Điều 6 · khoản 5 · điểm h; khoản 16 · điểm b",
      "verified": true
    },
    "motorbike": {
      "vnd_min": 800000,
      "vnd_max": 1000000,
      "license_deduction_points": 4,
      "source": "NĐ 168/2024 · Điều 7 · khoản 4 · điểm đ; khoản 13 · điểm b",
      "verified": true
    }
  },
  "NO-SEATBELT": {
    "car": {
      "vnd_min": 800000,
      "vnd_max": 1000000,
      "license_deduction_points": 0,
      "source": "NĐ 168/2024 · Điều 6 · khoản 3 · điểm k",
      "verified": true
    },
    "motorbike": {
      "vnd_min": null,
      "vnd_max": null,
      "license_deduction_points": null,
      "source": "chưa đối chiếu điều, khoản, điểm (cần xác minh)",
      "verified": false
    }
  },
  "STOP-LINE": {
    "car": {
      "vnd_min": null,
      "vnd_max": null,
      "license_deduction_points": null,
      "source": "chưa đối chiếu điều, khoản, điểm (cần xác minh)",
      "verified": false
    },
    "motorbike": {
      "vnd_min": null,
      "vnd_max": null,
      "license_deduction_points": null,
      "source": "chưa đối chiếu điều, khoản, điểm (cần xác minh)",
      "verified": false
    }
  },
  "NO-PRIORITY": {
    "car": {
      "vnd_min": null,
      "vnd_max": null,
      "license_deduction_points": null,
      "source": "chưa đối chiếu điều, khoản, điểm (cần xác minh)",
      "verified": false
    },
    "motorbike": {
      "vnd_min": null,
      "vnd_max": null,
      "license_deduction_points": null,
      "source": "chưa đối chiếu điều, khoản, điểm (cần xác minh)",
      "verified": false
    }
  }
});
export const PENALTY_VEHICLE_CLASS_GROUPS = __freeze({
  "car": [
    "car",
    "bus",
    "truck"
  ],
  "motorbike": [
    "motorbike"
  ]
});
export const VMS_IDS = __freeze([
  "VMS-01",
  "VMS-02",
  "VMS-03",
  "VMS-04"
]);
export const VMS_MODES = __freeze([
  "auto",
  "manual"
]);
export const VMS_TEXT_MAX = 60;
export const ROLES = __freeze([
  {
    "id": "citizen",
    "label": "Công dân"
  },
  {
    "id": "officer",
    "label": "Cán bộ xử lý"
  },
  {
    "id": "commander",
    "label": "Chỉ huy trực ban"
  },
  {
    "id": "admin",
    "label": "Quản trị hệ thống"
  },
  {
    "id": "station",
    "label": "Trạm giám sát"
  },
  {
    "id": "system",
    "label": "Hệ thống"
  }
]);
export const ROLE_LABELS = __freeze({
  "citizen": "Công dân",
  "officer": "Cán bộ xử lý",
  "commander": "Chỉ huy trực ban",
  "admin": "Quản trị hệ thống",
  "station": "Trạm giám sát",
  "system": "Hệ thống"
});
export const ROLE_LABEL_FALLBACK = "Không rõ vai trò";
export const VIOLATION_STATUS_LABELS = __freeze({
  "new": "Mới ghi nhận",
  "needs_review": "Cần xác minh",
  "confirmed": "Đã xác nhận",
  "notified": "Đã thông báo",
  "paid": "Đã nộp phạt",
  "disputed": "Đang khiếu nại",
  "dismissed": "Đã gỡ"
});
export const COMPLAINT_KIND_LABELS = __freeze({
  "priority_vehicle": "Xe được ưu tiên đi trước",
  "wrong_plate": "Sai biển số, không phải xe của tôi",
  "other": "Lý do khác",
  "auto_1pct": "Hệ thống tự động ghi nhận (1%)"
});
export const COMPLAINT_STATUS_LABELS = __freeze({
  "officer": {
    "open": "Chờ xử lý",
    "resolved": "Đã gỡ vi phạm",
    "rejected": "Đã giữ vi phạm"
  },
  "citizen": {
    "open": "Đang chờ cán bộ xử lý",
    "resolved": "Được chấp nhận, vi phạm đã được gỡ",
    "rejected": "Chưa được chấp nhận, vi phạm vẫn có hiệu lực"
  }
});
export const EVIDENCE_KIND_LABELS = __freeze({
  "before": "Trước khi vượt vạch",
  "after": "Sau khi vượt vạch",
  "plate_crop": "Ảnh biển số"
});
export const EVIDENCE_KIND_FALLBACK = "Bằng chứng";
export const SCENARIO_LANE_BLOCK_JUNCTION_ID = "HX-01";
export const SCENARIO_PLATES = __freeze([
  {
    "slot": 1,
    "gen": 0,
    "plate": "51K-888.88",
    "vehicle_class": "car"
  },
  {
    "slot": 2,
    "gen": 0,
    "plate": "59-X9 999.99",
    "vehicle_class": "motorbike"
  },
  {
    "slot": 3,
    "gen": 0,
    "plate": "51K-111.11",
    "vehicle_class": "car"
  },
  {
    "slot": 4,
    "gen": 0,
    "plate": "59-A1 222.22",
    "vehicle_class": "motorbike"
  },
  {
    "slot": 5,
    "gen": 0,
    "plate": "51G-333.33",
    "vehicle_class": "car"
  },
  {
    "slot": 6,
    "gen": 0,
    "plate": "59-B2 444.44",
    "vehicle_class": "motorbike"
  }
]);
export const SEED_PLATES = 31031;
export const PLATE_SERIES = "ABCDEFGHKLMNPRSTUVWXYZ";
export const PLATE_COLORS = __freeze([
  "trắng",
  "đen",
  "xám",
  "bạc",
  "đỏ",
  "xanh dương",
  "xanh lá",
  "vàng",
  "nâu",
  "cam",
  "hồng",
  "tím"
]);
export const TREASURY_ACCOUNT = __freeze({
  "beneficiaryName": "Trung tâm Xử phạt Giao thông Mẫu",
  "accountHolder": "TRUNG TAM XU PHAT GIAO THONG MAU",
  "bankName": "Ngân hàng Mẫu",
  "bankBin": "000000",
  "accountNumber": "0000000001",
  "currency": "VND",
  "isSample": true,
  "note": "Tài khoản mẫu dùng cho mã QR cục bộ, không phải tài khoản thật."
});
export const DEFAULT_API_BASE = "http://127.0.0.1:8900";
export const DEFAULT_CAMERA_ID = "CAM-HX-001";
export const VIOLATION_LIFECYCLE = __freeze({
  "initialState": "needs_review",
  "licensePointsMax": 12,
  "states": [
    {
      "id": "needs_review",
      "terminal": false,
      "pointsDeducted": false,
      "paymentAllowed": false
    },
    {
      "id": "confirmed",
      "terminal": false,
      "pointsDeducted": true,
      "paymentAllowed": false
    },
    {
      "id": "notified",
      "terminal": false,
      "pointsDeducted": true,
      "paymentAllowed": true
    },
    {
      "id": "paid",
      "terminal": true,
      "pointsDeducted": true,
      "paymentAllowed": false
    },
    {
      "id": "appealed",
      "terminal": false,
      "pointsDeducted": true,
      "paymentAllowed": false
    },
    {
      "id": "upheld",
      "terminal": false,
      "pointsDeducted": true,
      "paymentAllowed": false
    },
    {
      "id": "cancelled",
      "terminal": true,
      "pointsDeducted": false,
      "paymentAllowed": false
    },
    {
      "id": "dismissed",
      "terminal": true,
      "pointsDeducted": false,
      "paymentAllowed": false
    }
  ],
  "transitions": [
    {
      "from": "needs_review",
      "to": "confirmed",
      "roles": [
        "officer",
        "commander",
        "admin",
        "system"
      ],
      "effects": [
        "deduct_points"
      ]
    },
    {
      "from": "needs_review",
      "to": "dismissed",
      "roles": [
        "officer",
        "commander",
        "admin"
      ],
      "effects": []
    },
    {
      "from": "confirmed",
      "to": "notified",
      "roles": [
        "officer",
        "commander",
        "admin",
        "system"
      ],
      "effects": [
        "allow_payment"
      ]
    },
    {
      "from": "confirmed",
      "to": "dismissed",
      "roles": [
        "officer",
        "commander",
        "admin"
      ],
      "effects": [
        "refund_points"
      ]
    },
    {
      "from": "notified",
      "to": "paid",
      "roles": [
        "citizen"
      ],
      "effects": []
    },
    {
      "from": "notified",
      "to": "appealed",
      "roles": [
        "citizen",
        "system"
      ],
      "effects": []
    },
    {
      "from": "appealed",
      "to": "upheld",
      "roles": [
        "officer",
        "commander",
        "admin"
      ],
      "effects": []
    },
    {
      "from": "appealed",
      "to": "cancelled",
      "roles": [
        "officer",
        "commander",
        "admin"
      ],
      "effects": [
        "refund_points"
      ]
    },
    {
      "from": "upheld",
      "to": "notified",
      "roles": [
        "officer",
        "commander",
        "admin",
        "system"
      ],
      "effects": [
        "allow_payment"
      ]
    }
  ]
});
