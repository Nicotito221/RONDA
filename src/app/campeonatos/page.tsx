export const metadata = { title: "Campeonatos" };

export default function Campeonatos() {
  return (
    <>
      <h1>Campeonatos</h1>
      <section className="card">
        <h2>No hay campeonatos publicados</h2>
        <p className="muted">
          Cuando haya campeonatos, vas a ver acá el calendario, el nivel permitido, los cupos y las reglas antes de pagar.
          No vendemos acceso a eventos que todavía no existen.
        </p>
        <p className="small muted">El catálogo y las inscripciones llegan en la etapa 2; las llaves y jurados, en la etapa 4.</p>
      </section>
      <section className="card">
        <h2>Cómo van a funcionar</h2>
        <ul className="muted">
          <li>Eliminación directa de 8 o 16 participantes, por nivel.</li>
          <li>Sorteo publicado con su semilla, reproducible por cualquiera.</li>
          <li>Tres jurados con una rúbrica publicada; el público entrega una distinción aparte.</li>
          <li>La membresía permite inscribirte, pero no garantiza plaza en un torneo completo.</li>
        </ul>
      </section>
    </>
  );
}
