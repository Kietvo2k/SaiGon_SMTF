// Bộ đếm thao tác Firestore của phía Function (M1-HARDEN), dùng cho test ngân sách QUOTA-01.
// Đếm đúng các lệnh đọc/ghi thực thi trong route; không thay đổi hành vi nghiệp vụ.
export const firestoreOps = { reads: 0, writes: 0 };

export function resetFirestoreOps(): void {
  firestoreOps.reads = 0;
  firestoreOps.writes = 0;
}

export function addFirestoreReads(count = 1): void {
  if (Number.isFinite(count) && count > 0) firestoreOps.reads += Math.trunc(count);
}

export function addFirestoreWrites(count = 1): void {
  if (Number.isFinite(count) && count > 0) firestoreOps.writes += Math.trunc(count);
}
