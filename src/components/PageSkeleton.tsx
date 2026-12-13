/** Esqueleto mientras carga una pantalla: mantiene el lugar y avisa que está ocupada. */
export function PageSkeleton() {
  return (
    <div className="skeleton-page" aria-busy="true" aria-live="polite">
      <span className="sr-only">Cargando…</span>
      <div className="sk sk-title" />
      <div className="sk sk-line" />
      <div className="sk-grid">
        <div className="sk sk-card" />
        <div className="sk sk-card" />
      </div>
      <div className="sk sk-card wide" />
    </div>
  );
}
