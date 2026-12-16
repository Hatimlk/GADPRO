import { describe, expect, it } from 'vitest';
import { getActiveModule, getPostLoginPath, getWorkspaceNavigation } from '../../web/src/lib/workspaces.ts';

const instances = { module: 'cheques', role: 'Utilisateur', permissions: ['read'], legacyUserId: '7' };
const commercial = { module: 'impayes', role: 'commercial', permissions: ['read'], legacyUserId: 'legacy-7' };
const logistics = { module: 'logistique', role: 'fleet_manager', permissions: ['dashboard.read'] };

describe('navigation PROGAD', () => {
  it.each([
    ['administration et trois modules', true, [instances, commercial, logistics], '/dashboard', ['dashboard', 'cheques', 'impayes', 'logistique', 'administration'], true],
    ['commercial', false, [commercial], '/impayes/mes-dossiers', ['impayes'], false],
    ['instances', false, [instances], '/cheques', ['cheques'], false],
    ['logistique', false, [logistics], '/logistique', ['logistique'], false],
    ['deux modules', false, [logistics, commercial], '/dashboard', ['dashboard', 'impayes', 'logistique'], true],
    ['sans accès', false, [], '/dashboard', [], false],
    ['administration seule', true, [], '/administration', ['administration'], false],
    ['administration et un module', true, [instances], '/dashboard', ['dashboard', 'cheques', 'administration'], true],
  ])('%s', (_case, platformAdmin, accesses, entry, options, showSwitcher) => {
    const navigation = getWorkspaceNavigation({ platformAdmin, accesses });
    expect(navigation.entry).toBe(entry);
    expect(navigation.options.map((option) => option.id)).toEqual(options);
    expect(navigation.showSwitcher).toBe(showSwitcher);
  });

  it('applique les exigences réelles de lecture et de correspondance historique', () => {
    const accesses = [
      { ...instances, permissions: ['write'] },
      { ...commercial, legacyUserId: undefined },
      { ...logistics, permissions: ['assets.read'] },
      { module: 'administration', role: 'admin', permissions: ['*'] },
    ];
    expect(getWorkspaceNavigation({ accesses }).options).toEqual([]);
    expect(getWorkspaceNavigation({ accesses: [{ ...logistics, permissions: ['*'] }] }).entry).toBe('/logistique');
    expect(getWorkspaceNavigation({ accesses: [{ ...commercial, role: 'admin' }] }).entry).toBe('/impayes/dashboard');
  });

  it('reconnaît les pages de détail sans confondre deux préfixes', () => {
    expect(getActiveModule('/impayes/dossiers/32')?.id).toBe('impayes');
    expect(getActiveModule('/logistique/parc/12')?.id).toBe('logistique');
    expect(getActiveModule('/cheques/consommations/branches/NORD')?.id).toBe('cheques');
    expect(getActiveModule('/cheques-autre')).toBeUndefined();
  });

  it('préserve les liens directs internes et écarte les destinations externes', () => {
    const entry = '/cheques';
    const destination = '/cheques/regles?q=règlement#details';
    expect(getPostLoginPath(destination, entry)).toBe('/cheques/regles?q=r%C3%A8glement#details');
    for (const invalid of [null, '//example.test', '/\\example.test', '/login?next=1', '/logistique/../login/', 'https://example.test/cheques']) {
      expect(getPostLoginPath(invalid, entry)).toBe(entry);
    }
  });
});
