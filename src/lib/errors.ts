export interface FailureCopy {
  title: string;
  body: string;
  action: string;
}

/**
 * Message affiché quand les données du compte ne se chargent pas : on distingue
 * une coupure réseau d'un serveur injoignable, pour ne pas renvoyer
 * l'utilisateur à sa connexion quand la panne vient de l'hébergeur.
 */
export function workspaceFailureCopy(online: boolean): FailureCopy {
  if (!online) {
    return {
      title: 'Tu es hors-ligne',
      body: 'Tes données restent enregistrées sur ton compte. Reconnecte cet appareil à internet, puis réessaie.',
      action: 'Réessayer',
    };
  }
  return {
    title: 'Le serveur ne répond pas',
    body: "Ce n'est pas ton appareil : Libre n'arrive pas à joindre ses serveurs. Tes données sont intactes, réessaie dans un instant.",
    action: 'Réessayer',
  };
}
