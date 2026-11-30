const safeRuleIdentifiers = {
  'finance.payment_due_soon': 'Financeiro: vencimento',
  'finance.payment_overdue': 'Financeiro: pagamento pendente',
  'finance.payment_received': 'Financeiro: recebimento',
  'finance.weekly_pending_summary': 'Financeiro: resumo',
  'studio.weekly_finance_summary': 'Financeiro: resumo',
  'agenda.lesson_reminder': 'Agenda: aula',
  'agenda.attendance_confirmation': 'Agenda: presença',
  'agenda.cancellation_alert': 'Agenda: cancelamento',
  'agenda.reschedule_suggestion': 'Agenda: reposição',
  'students.no_upcoming_lesson': 'Aluno: aula pendente',
  'students.incomplete_enrollment': 'Aluno: cadastro',
  'students.recurring_absence': 'Aluno: faltas',
  'students.churn_risk': 'Aluno: acompanhamento',
  'studio.teacher_activity_summary': 'Estúdio: atividade',
  'studio.schedule_occupancy': 'Estúdio: agenda',
  'studio.admin_pending': 'Estúdio: pendências',
  'crm.follow_up_due': 'CRM: retorno',
};

export const createPushContent = (ruleKey, showIdentifier, identifier) => {
  const safeIdentifier = typeof identifier === 'string'
    ? identifier.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100)
    : '';
  const body = showIdentifier
    ? safeIdentifier || safeRuleIdentifiers[ruleKey] || 'Você tem um novo aviso'
    : 'Você tem um novo aviso';

  return {
    title: 'Maeztro',
    body,
    url: '/login?next=%2FAutomations',
  };
};
