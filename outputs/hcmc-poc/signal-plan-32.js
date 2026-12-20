// Kế hoạch đèn M1 — cụm Hàng Xanh. Thuần JS, chạy được trong Node.
// group_axis_deg: hướng trục đường chính tại nút (độ, 0–180, trong hệ cảnh x–z).
// Quy tắc suy trục: đường cấp cao nhất qua nút (trunk > primary > …); cùng cấp thì
// tổng chiều dài cạnh qua nút lớn nhất; trục = hướng trung bình modulo 180° của các
// nhánh thuộc đường đó (đã tra trên road-graph-31.json).
// HX-06 (Ngã tư Hàng Xanh ∩ Xô Viết Nghệ Tĩnh) có hai đường CÙNG CẤP; chọn trục Hàng Xanh
// 171,4° vì gần trục dọc cụm Hàng Xanh (HX-01/HX-05 ≈ 160°) nên nhóm pha liền mạch dọc Điện
// Biên Phủ – Hàng Xanh; Xô Viết Nghệ Tĩnh 98° lệch trục rõ rệt nên xếp nhóm 1.
import { SIGNAL_PLAN_32 } from './catalog-gen.js?v=1';
export { SIGNAL_PLAN_32 };

export const SIGNAL_PLAN_32_VERSION = 'signal-plan-32a';

export function buildSignalPlan32({ graph, nodeMap }) {
  const index = new Map(graph.nodes.map((n, i) => [n.id, i]));
  const metaByOsm = new Map(nodeMap.map(m => [m.osm_id, m]));
  // Chỉ dựng kế hoạch cho nút có trong nodeMap: fixture di sản (6 nút HX) giữ 6 nút/5 cụm,
  // 3D app=smart truyền NODE_MAP_32 đầy đủ (12 nút, gồm 5 cụm Bac-01..05) nên có đủ 10 cụm.
  const planRows = SIGNAL_PLAN_32.filter(row => metaByOsm.has(row.osm_id));
  const rowByOsm = new Map(planRows.map(r => [r.osm_id, r]));
  const signalNodes = [], offset = new Map();
  // Cụm gom THEO node_map (cluster_id), không theo khoảng cách hình học.
  const clusters = [];
  for (const row of planRows) {
    const meta = metaByOsm.get(row.osm_id);
    let cluster = clusters.find(c => c.cluster_id === meta.cluster_id);
    if (!cluster) {
      cluster = { cluster_id: meta.cluster_id, name: row.name || row.node_id, nodeIds: [], offset_s: row.offset_s };
      clusters.push(cluster);
    }
    const ni = index.get(row.osm_id);
    if (ni === undefined) throw new Error(`graph thiếu nút ${row.osm_id}`);
    cluster.nodeIds.push(ni);
    signalNodes.push(ni);
    offset.set(ni, cluster.offset_s);
  }
  // arriveGroup theo st = edge*2 + (dir>0 ? 0 : 1): nhóm 0 nếu |cos(hướng vào − trục)| > 0,5.
  const arriveGroup = new Uint8Array(graph.edges.length * 2);
  const E = graph.edges;
  for (let st = 0; st < arriveGroup.length; st++) {
    const e = st >> 1, dir = st & 1 ? -1 : 1;
    const toId = dir > 0 ? E[e].to : E[e].from;
    const row = rowByOsm.get(toId);
    if (!row) continue;
    const c = E[e].c, n = c.length / 2;
    const head = dir > 0
      ? Math.atan2(c[n * 2 - 1] - c[n * 2 - 3], c[n * 2 - 2] - c[n * 2 - 4])
      : Math.atan2(c[3] - c[1], c[2] - c[0]);
    arriveGroup[st] = Math.abs(Math.cos(head - row.group_axis_deg * Math.PI / 180)) > 0.5 ? 0 : 1;
  }
  // Đoạn nối hai điểm dữ liệu trong cùng giao lộ không tạo thêm vạch đèn bên trong.
  const clusterOf=new Map(clusters.flatMap(c=>c.nodeIds.map(n=>[graph.nodes[n].id,c.cluster_id])));
  const internalSt=new Set();
  graph.edges.forEach((e,k)=>{
    if(clusterOf.has(e.from) && clusterOf.get(e.from)===clusterOf.get(e.to)) { internalSt.add(k*2); internalSt.add(k*2+1); }
  });
  return { signalNodes, offset, arriveGroup, clusters, internalSt };
}
