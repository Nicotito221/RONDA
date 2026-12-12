export interface TournamentCard {
  slug: string;
  name: string;
  status: string;
  level_min: number;
  level_max: number;
  size: number;
  starts_at: string;
  registration_closes_at: string;
  time_zone: string;
  organizer_name: string;
  is_test_data: boolean;
  seats_taken: number;
  my_status: string | null;
}

export const T_STATUS: Record<string, { text: string; tone: string }> = {
  publicado: { text: "Próximamente", tone: "" },
  inscripcion_abierta: { text: "Inscripción abierta", tone: "lime" },
  inscripcion_cerrada: { text: "Inscripción cerrada", tone: "warn" },
  en_curso: { text: "En curso", tone: "pink" },
  finalizado: { text: "Finalizado", tone: "" },
  cancelado: { text: "Cancelado", tone: "pink" },
};

