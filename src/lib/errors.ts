import { RpcError } from "@/lib/db/types";

/** Mensajes para los códigos de negocio que devuelven las funciones del servidor. */
export const ERROR_MESSAGES: Record<string, string> = {
  no_autenticado: "Necesitás ingresar para hacer esto.",
  completa_tu_perfil: "Completá tu perfil antes de seguir.",
  debe_ser_mayor: "RONDA es solo para mayores de 18 años.",
  reglas_no_aceptadas: "Tenés que aceptar las reglas de la comunidad.",
  zona_horaria_invalida: "Elegí una zona horaria de la lista.",
  alias_invalido: "El alias debe tener entre 2 y 24 caracteres: letras, números, punto, guion o guion bajo.",
  alias_en_uso: "Ese alias ya está en uso.",
  no_podes_desafiarte: "No podés desafiarte a vos.",
  rival_no_disponible: "Esa persona no está disponible para desafíos.",
  desafio_ya_pendiente: "Ya hay un desafío pendiente entre ustedes.",
  demasiados_desafios_pendientes: "Tenés demasiados desafíos esperando respuesta.",
  desafio_no_encontrado: "No encontramos ese desafío.",
  desafio_cerrado: "Ese desafío ya fue respondido.",
  desafio_vencido: "El desafío venció.",
  batalla_no_encontrada: "No encontramos esa batalla.",
  ya_decidido: "La batalla ya tiene modalidad elegida.",
  alguien_ya_esta_en_vivo: "Uno de los dos ya está en otra batalla en vivo.",
  no_se_puede_programar: "Esta batalla ya no se puede programar.",
  check_in_abierto: "El check-in ya abrió: no se puede reprogramar.",
  horario_muy_cercano: "Proponé un horario al menos 15 minutos más adelante.",
  horario_muy_lejano: "Proponé un horario dentro de los próximos 60 días.",
  solapa_con_tu_agenda: "Ese horario se superpone con otra batalla tuya.",
  solapa_con_la_agenda_de_un_participante: "Ese horario se superpone con otra batalla de alguno de los dos.",
  version_desactualizada: "La propuesta cambió. Revisá la versión actual.",
  propuesta_vencida: "La propuesta venció.",
  esperando_al_rival: "Ya aceptaste tu propia propuesta: falta tu rival.",
  propuesta_no_encontrada: "No encontramos esa propuesta.",
  no_se_puede_cancelar: "La batalla ya no se puede cancelar.",
  evento_cerrado: "El evento ya terminó.",
  campeonato_no_encontrado: "No encontramos ese campeonato.",
  ya_inscripto: "Ya estás inscripto.",
  inscripcion_cerrada: "La inscripción no está abierta.",
  no_elegible_nivel: "Tu nivel no está dentro del permitido.",
  sin_cobertura_para_el_inicio: "Necesitás una membresía paga que cubra la fecha de inicio.",
  limite_de_torneos: "Llegaste al límite de torneos simultáneos de tu plan.",
  ya_no_se_puede_retirar: "El campeonato ya empezó.",
  opcion_invalida: "Esa opción no es válida.",
  sin_reserva: "La reserva de rival ya no está vigente.",
  check_in_no_disponible: "El check-in abre 10 minutos antes del horario.",
  preparacion_no_disponible: "La batalla no está en preparación.",
  comprobacion_incompleta: "Completá la prueba de cámara, micrófono y auriculares antes de confirmar.",
  competidor_no_vota: "Los competidores no votan su propia batalla.",
  voto_no_disponible: "Esta batalla no tiene voto del público.",
  votacion_cerrada: "La votación está cerrada.",
  visualizacion_insuficiente: "Para votar tenés que haber mirado al menos un turno de cada MC.",
  voto_duplicado: "Ya votaste en esta batalla.",
  no_inscripto: "No estás inscripto.",
  permiso_insuficiente: "No tenés permiso para hacer esto.",
  slug_en_uso: "Ya existe un campeonato con ese identificador.",
  datos_invalidos: "Revisá las fechas y los cupos.",
  transicion_invalida: "Ese cambio de estado no está permitido.",
  cupo_minimo_no_alcanzado: "No se alcanzó el mínimo de participantes.",
  motivo_requerido: "Indicá el motivo.",
};

export function errorCode(e: unknown): string {
  return e instanceof RpcError ? e.code : "error";
}

export function errorMessage(code: string | undefined | null): string | null {
  if (!code) return null;
  return ERROR_MESSAGES[code] ?? "No pudimos completar la operación. Probá de nuevo.";
}
