import { describe, expect, it } from 'vitest';
import { workspaceFailureCopy } from './errors';

describe('workspaceFailureCopy', () => {
  it('parle de la connexion de l’appareil quand on est hors-ligne', () => {
    const copy = workspaceFailureCopy(false);
    expect(copy.title).toBe('Tu es hors-ligne');
    expect(copy.body).toContain('Reconnecte cet appareil');
    expect(copy.action).toBe('Réessayer');
  });

  it('n’accuse pas la connexion quand le serveur ne répond pas', () => {
    const copy = workspaceFailureCopy(true);
    expect(copy.title).toBe('Le serveur ne répond pas');
    expect(copy.body).toContain("Ce n'est pas ton appareil");
    expect(copy.body).not.toContain('Vérifie ta connexion');
  });
});
