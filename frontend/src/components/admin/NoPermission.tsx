export const NO_PERMISSION_MESSAGE = "Bạn không có quyền xem mục này";

/** Shown in place of an admin view when the API answers 403. */
export function NoPermission() {
  return <p role="status" className="border border-[var(--hairline-strong)] bg-[var(--surface-raised)] p-8 font-italic italic text-[var(--text-muted)]">{NO_PERMISSION_MESSAGE}</p>;
}
