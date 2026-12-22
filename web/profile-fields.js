// Every key of the profile: the server validates a save with it, the settings window draws it.
export const PROFILE_GROUPS = [
  { key: 'repos', label: 'Dépôts' },
  { key: 'tickets', label: 'Tickets' },
  { key: 'forge', label: 'Forge et messages' },
  { key: 'tools', label: 'Outils' },
  { key: 'other', label: 'Autres' },
];

export const PROFILE_FIELDS = [
  { key: 'workspace', group: 'repos', type: 'path', label: 'Dossier des projets', help: 'Le dossier qui contient les dépôts.' },
  { key: 'rootSpace', group: 'repos', type: 'text', label: 'Nom de l’espace root', help: 'L’espace où s’ouvrent les sessions lancées sans dépôt. Vide : root.' },
  { key: 'worktreeRoots', group: 'repos', type: 'list', label: 'Dossiers des worktrees suivis', help: 'Séparés par des virgules. Vide : le dossier des projets.' },
  { key: 'worktreesDir', group: 'repos', type: 'path', label: 'Dossier des worktrees', help: 'Où chercher un worktree par son nom. Vide : .worktrees dans le dossier des projets.' },
  { key: 'startRepo', group: 'repos', type: 'text', label: 'Dépôt de départ', help: 'Le dépôt où s’ouvre une session lancée depuis un ticket.' },
  { key: 'handoffDir', group: 'repos', type: 'path', label: 'Dossier des notes de reprise', help: 'Où l’autocompact écrit sa note.' },
  { key: 'profileRules', group: 'repos', type: 'path', label: 'Dossier de tes règles', help: 'Des règles à toi, posées à la prochaine installation.' },
  { key: 'ticketSources', group: 'tickets', type: 'list', label: 'Sources de tickets', help: 'github, gitlab, jira, séparés par des virgules. Vide : Jira quand son adresse est réglée.' },
  { key: 'ticketPrefixes', group: 'tickets', type: 'list', label: 'Préfixes des tickets', help: 'En majuscules, séparés par des virgules. Vide : toute clé du genre ABC-12.' },
  { key: 'ticketStartSteps', group: 'tickets', type: 'lines', label: 'Étapes d’une session lancée d’un ticket', help: 'Une par ligne, {key} vaut le ticket. Vide : les étapes de Claudar.' },
  { key: 'jira', group: 'tickets', type: 'object', label: 'Jira', help: 'Les tickets assignés et leurs liens.', fields: [
    { key: 'site', type: 'url', label: 'Adresse du site', help: 'L’adresse de ton site Jira, en https.' },
    { key: 'tokenFile', type: 'path', label: 'Fichier du jeton', help: 'Le chemin du fichier qui contient le jeton, pas le jeton.' },
  ] },
  { key: 'gitlab', group: 'forge', type: 'object', label: 'GitLab', help: 'Les merge requests de ta forge.', fields: [
    { key: 'host', type: 'hosts', label: 'Hôte', help: 'Sans https, plusieurs séparés par des virgules. Le premier est celui par défaut, gitlab.com reste reconnu.' },
    { key: 'defaultGroup', type: 'text', label: 'Groupe par défaut', help: 'Le groupe d’un dépôt cité sans son chemin.' },
    { key: 'groupOf', type: 'map', label: 'Groupe de chaque dépôt', help: 'En JSON : le nom du dépôt, puis son groupe.' },
  ] },
  { key: 'github', group: 'forge', type: 'object', label: 'GitHub', help: 'Les pull requests d’un GitHub Enterprise.', fields: [
    { key: 'host', type: 'hosts', label: 'Hôte', help: 'Sans https, plusieurs séparés par des virgules. Le premier est celui par défaut, github.com reste reconnu.' },
  ] },
  { key: 'slack', group: 'forge', type: 'object', label: 'Slack', help: 'Les liens vers l’application.', fields: [
    { key: 'teamId', type: 'text', label: 'Identifiant de l’espace', help: 'Commence par T.' },
  ] },
  { key: 'browser', group: 'tools', type: 'object', label: 'Navigateur', help: 'Ce que claudar-open ouvre.', fields: [
    { key: 'base', type: 'url', label: 'Serveur de dev', help: 'L’adresse sur laquelle un chemin est résolu.' },
    { key: 'storybook', type: 'url', label: 'Storybook', help: 'L’adresse de ton Storybook.' },
  ] },
  { key: 'apis', group: 'tools', type: 'json', label: 'APIs', help: 'La description de tes APIs et de leurs identités, en JSON.' },
  { key: 'slots', group: 'tools', type: 'object', label: 'Slots Docker', help: 'Les piles Docker numérotées.', fields: [
    { key: 'dir', type: 'path', label: 'Dossier des slots', help: 'Le dossier qui contient les slots.' },
    { key: 'ticketLabel', type: 'text', label: 'Label du ticket', help: 'Le label Docker qui porte le ticket. Vide : ticket.' },
    { key: 'slotLabel', type: 'text', label: 'Label du slot', help: 'Le label Docker qui porte le numéro. Vide : slot.' },
    { key: 'reposEnv', type: 'text', label: 'Variable des dépôts', help: 'La variable qui donne le dossier des projets à la commande slots.' },
  ] },
  { key: 'orchestratorModel', group: 'tools', type: 'text', label: 'Modèle de l’orchestrateur', help: 'Un alias (opus, sonnet, haiku, fable) ou un identifiant de modèle. Vide : sonnet.' },
  { key: 'missions', group: 'tools', type: 'sections', label: 'Missions des sous-sessions', help: 'En JSON : la mission (research, plan, build, check), puis excludedRules (fichiers de règles retirés) et skillsOff (skills coupés, hors plugins).' },
  { key: 'autoCompactWindow', group: 'tools', type: 'number', label: 'Fenêtre d’autocompact de Claude Code', help: 'En tokens, de 100000 à 1000000, pour les sessions lancées ou reprises par Claudar. Vide : 1000000.' },
  { key: 'screenshot', group: 'tools', type: 'object', label: 'Capture d’écran', help: 'La commande qui photographie le bureau. Sans réglage : cosmic-screenshot (bureau COSMIC), sinon le navigateur demande quel écran partager.', fields: [
    { key: 'command', type: 'text', label: 'Commande de l’écran entier', help: 'Sans shell. {dir} vaut le dossier où écrire le PNG. Vide : cosmic-screenshot.' },
    { key: 'regionCommand', type: 'text', label: 'Commande d’une zone', help: 'Elle fait dessiner la zone puis écrit le PNG dans {dir}. Vide : cosmic-screenshot.' },
  ] },
  { key: 'layerUpdate', group: 'tools', type: 'object', label: 'Mise à jour de la couche locale', help: 'Le bouton de mise à jour de la barre du haut.', fields: [
    { key: 'composeDir', type: 'path', label: 'Dossier Docker Compose', help: 'Le dossier du fichier compose.' },
  ] },
  { key: 'addons', group: 'other', type: 'sections', label: 'Réglages des addons installés', help: 'En JSON : l’identifiant de l’addon, puis ses réglages.' },
  { key: 'e2eLockDir', group: 'other', type: 'text', label: 'Dossier des verrous de tests', help: 'Le nom d’un dossier temporaire où les tests e2e posent un verrou.' },
  { key: 'flows', group: 'other', type: 'map', label: 'Flux de livraison', help: 'En JSON : le nom du dossier d’un dépôt, puis un fichier de ~/.config/claudar/flows/.' },
  { key: 'modNoticeEndings', group: 'other', type: 'lines', label: 'Fins de notices des mods', help: 'Une par ligne : des fins de phrase à recoller dans la barre d’état.' },
];
