// Bộ đếm thao tác Firestore/RTDB của phía Function (M1-HARDEN, M1-QUOTA), dùng cho test ngân sách QUOTA-01.
// Đếm đúng các lệnh đọc/ghi thực thi trong route; không thay đổi hành vi nghiệp vụ.
export const firestoreOps = {
  reads: 0,
  writes: 0,
  rtdbReads: 0,
  rtdbWrites: 0,
  rtdbBytesDownloaded: 0,
};

export function resetFirestoreOps(): void {
  firestoreOps.reads = 0;
  firestoreOps.writes = 0;
  firestoreOps.rtdbReads = 0;
  firestoreOps.rtdbWrites = 0;
  firestoreOps.rtdbBytesDownloaded = 0;
}

export function addFirestoreReads(count = 1): void {
  if (Number.isFinite(count) && count > 0) firestoreOps.reads += Math.trunc(count);
}

export function addFirestoreWrites(count = 1): void {
  if (Number.isFinite(count) && count > 0) firestoreOps.writes += Math.trunc(count);
}

export function addRtdbReads(count = 1): void {
  if (Number.isFinite(count) && count > 0) firestoreOps.rtdbReads += Math.trunc(count);
}

export function addRtdbWrites(count = 1): void {
  if (Number.isFinite(count) && count > 0) firestoreOps.rtdbWrites += Math.trunc(count);
}

export function addRtdbBytesDownloaded(bytes = 0): void {
  if (Number.isFinite(bytes) && bytes > 0) firestoreOps.rtdbBytesDownloaded += Math.trunc(bytes);
}
