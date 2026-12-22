const unknown = { status: 404, json: { code: 'unknown_task', message: 'Cette tâche n’est plus dans le backlog.' } };

export function backlogRoutes({ backlog, broadcast }) {
  const announce = () => broadcast('backlog', backlog.list());
  return {
    'GET /backlog': async () => ({ json: backlog.list() }),
    'POST /backlog': async ({ body }) => {
      const task = backlog.add(body);
      announce();
      return { status: 201, json: { task } };
    },
    'POST /backlog/update': async ({ body }) => {
      const task = backlog.update(String(body.id ?? ''), body);
      if (!task) return unknown;
      announce();
      return { json: { task } };
    },
    'POST /backlog/delete': async ({ body }) => {
      if (!backlog.remove(String(body.id ?? ''))) return unknown;
      announce();
      return { status: 204 };
    },
  };
}
