/**
 * Textos de las políticas. BORRADORES para el piloto: deben revisarse con un
 * profesional antes de publicarse. La versión y el estado (borrador / vigente)
 * viven en la base (legal_policies); este archivo guarda el contenido.
 */
export interface PolicySection { title: string; body: string[] }
export interface Policy { code: string; title: string; summary: string; sections: PolicySection[] }

export const POLICIES: Record<string, Policy> = {
  terminos: {
    code: "terminos",
    title: "Términos y condiciones",
    summary: "Qué es RONDA, quién puede usarla y qué incluye la membresía RONDA Competidor.",
    sections: [
      { title: "Quién puede usar RONDA", body: [
        "RONDA es una plataforma de batallas de freestyle en vivo para personas mayores de 18 años. Al crear tu cuenta declarás tu edad y aceptás las reglas de la comunidad.",
        "Cada persona tiene una sola cuenta. No podés usar la cuenta de otra persona ni hacerte pasar por alguien.",
      ] },
      { title: "Acceso gratuito", body: [
        "Crear un perfil, entrenar, buscar rivales, disputar y programar batallas casuales, mirar eventos públicos y votar cuando corresponda son gratuitos.",
      ] },
      { title: "RONDA Competidor", body: [
        "La membresía mensual habilita inscribirte a campeonatos elegibles según nivel, cupo y condiciones publicadas, con los límites de torneos simultáneos e inscripciones por período que se muestran antes del pago.",
        "No otorga puntos, votos, rivales más fáciles, decisiones favorables ni verificación profesional. Tampoco garantiza una plaza en un campeonato completo.",
        "Los beneficios empiezan cuando el proveedor de pagos confirma el cobro, no al volver de la pantalla de pago.",
        "Una inscripción confirmada se mantiene hasta que ese campeonato termine, aunque la membresía venza o se cancele después.",
      ] },
      { title: "Resultados y clasificación", body: [
        "En las batallas casuales el público elige un favorito y no cambia la clasificación competitiva. En los campeonatos decide un jurado con la rúbrica publicada antes del inicio.",
        "RONDA puede revisar, corregir o anular un resultado cuando haya una impugnación fundada o una falla técnica, dejando registro del motivo.",
      ] },
      { title: "Sin apuestas ni premios en dinero", body: [
        "El piloto no incluye apuestas ni premios monetarios.",
      ] },
    ],
  },
  reembolsos: {
    code: "reembolsos",
    title: "Cancelaciones, reembolsos y compensaciones",
    summary: "Cómo cancelar la renovación, qué pasa con tus torneos y cuándo corresponde una compensación.",
    sections: [
      { title: "Cancelar la renovación", body: [
        "Podés cancelar la renovación automática cuando quieras desde tu cuenta. Conservás los beneficios hasta el final del período ya pagado.",
        "Los campeonatos en los que ya estás inscripto siguen vigentes hasta que terminen.",
      ] },
      { title: "Pagos pendientes, rechazados y morosidad", body: [
        "Si un cobro queda pendiente o es rechazado, no se habilitan nuevas inscripciones hasta que se confirme. No se borran resultados ni se te saca de una batalla en curso por un problema de pago.",
      ] },
      { title: "Reembolsos", body: [
        "Podés pedir el reembolso de un cobro dentro de los plazos que fija la normativa de defensa del consumidor vigente. Si el reembolso se aprueba, la cobertura de ese período se cancela; las inscripciones ya jugadas no se modifican.",
      ] },
      { title: "Campeonato cancelado o reprogramado", body: [
        "Una reprogramación oficial no te quita la plaza. Si un campeonato se cancela, RONDA abre una compensación: restitución del cupo en otro torneo, crédito o reembolso, según el caso, y te avisa la decisión.",
      ] },
      { title: "Contracargos", body: [
        "Un contracargo se revisa con el proveedor de pagos. Mientras se resuelve pueden suspenderse nuevas inscripciones, sin afectar resultados ya obtenidos.",
      ] },
    ],
  },
  privacidad: {
    code: "privacidad",
    title: "Política de privacidad",
    summary: "Qué datos guardamos, para qué, quién los ve y cómo pedir su eliminación.",
    sections: [
      { title: "Qué datos guardamos", body: [
        "Cuenta (correo y alias), perfil artístico (país, zona horaria, estilos, experiencia), fecha de nacimiento para verificar mayoría de edad, historial de batallas, votos y resultados, e información de pagos que nos envía el proveedor. RONDA no guarda datos de tarjetas.",
      ] },
      { title: "Audio y video", body: [
        "Las batallas se transmiten en vivo. En el piloto no se graban salvo que se indique lo contrario antes de empezar.",
      ] },
      { title: "Quién ve tus datos", body: [
        "Tu alias, nivel, resultados y perfil público son visibles. Tu correo y tu fecha de nacimiento no se muestran.",
        "Los profesionales verificados nunca ven tu contacto: solo lo reciben si aceptás una propuesta y elegís compartirlo.",
        "Moderación ve los reportes y la información necesaria para resolverlos.",
      ] },
      { title: "Tus derechos", body: [
        "Podés pedir acceso, rectificación o eliminación de tus datos conforme a la Ley 25.326 de Protección de Datos Personales. Algunos registros (pagos, sanciones, resultados oficiales) se conservan el tiempo que exige la ley o para resolver disputas.",
      ] },
    ],
  },
  reglas: {
    code: "reglas",
    title: "Reglas de la comunidad",
    summary: "El freestyle es picante, pero hay límites. Esto es lo que no se tolera.",
    sections: [
      { title: "Dentro de la batalla", body: [
        "Vale el ingenio, la chicana y el contenido fuerte dentro del juego. No valen las amenazas reales, la difusión de datos personales ni los ataques por origen, religión, discapacidad, género u orientación sexual fuera del marco artístico.",
      ] },
      { title: "Prohibido", body: [
        "Contenido sexual explícito, menores de edad en cámara, acoso fuera de la batalla, spam, suplantación de identidad, manipulación de votos o cuentas múltiples.",
      ] },
      { title: "Reportes y sanciones", body: [
        "Podés reportar a una persona o una batalla. Moderación revisa cada reporte y puede descartar, advertir o suspender por un tiempo. Cada decisión queda registrada con su motivo.",
        "Una suspensión impide buscar rival, desafiar, votar, inscribirse y enviar propuestas mientras dure.",
      ] },
    ],
  },
};
