import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { GlobalHeader, platformContainer } from '../components/layout/GlobalHeader';
import { useApp } from '../lib/AppContext';
import { api } from '../lib/api';
import { getRoleLabel, getUserRole, getWorkspaceNavigation } from '../lib/workspaces';

export function ProfilePage({ changePassword = false }: { changePassword?: boolean }) {
  const { currentUser } = useApp();
  if (!currentUser) return null;
  const { entry, modules } = getWorkspaceNavigation(currentUser);
  return <div className="min-h-screen bg-[#F6F8FB]">
    <GlobalHeader />
    <main className={`${platformContainer} py-8`}>
      <section className="mx-auto max-w-xl rounded-2xl border border-[#E4E7EC] bg-white p-6 sm:p-8">
        <Link to={changePassword ? '/profil' : entry} className="text-sm font-medium text-[#173B70] underline underline-offset-4">
          {changePassword ? 'Mon profil' : 'Mes espaces de travail'}
        </Link>
        <h1 className="mb-5 mt-3 text-2xl font-semibold">{changePassword ? 'Modifier mon mot de passe' : 'Mon profil'}</h1>
        {changePassword ? <PasswordForm /> : <>
          <dl className="space-y-4 text-sm">
            <div><dt className="font-semibold">Nom complet</dt><dd className="break-words text-slate-600">{currentUser.name}</dd></div>
            <div><dt className="font-semibold">Adresse e-mail</dt><dd className="break-all text-slate-600">{currentUser.email}</dd></div>
            <div><dt className="font-semibold">Rôle</dt><dd className="text-slate-600">{getUserRole(currentUser)}</dd></div>
          </dl>
          {modules.length > 0 && <ul className="mt-5 space-y-1 border-t border-slate-200 pt-4 text-sm text-slate-600">
            {modules.map((module) => {
              const access = currentUser.accesses?.find((item) => item.module === module.id);
              return <li key={module.id}>{module.name} · {getRoleLabel(access?.role ?? '')}</li>;
            })}
          </ul>}
          <Link to="/profil/mot-de-passe" className="action secondary mt-6">Modifier mon mot de passe</Link>
        </>}
      </section>
    </main>
  </div>;
}

function PasswordForm() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setError('');
    setSaved(false);
    if (data.get('newPassword') !== data.get('confirmation')) {
      setError('Les deux nouveaux mots de passe doivent être identiques.');
      return;
    }
    setPending(true);
    try {
      await api.post('/auth/password', {
        currentPassword: data.get('currentPassword'), newPassword: data.get('newPassword'),
      });
      form.reset();
      setSaved(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossible de modifier le mot de passe.');
    } finally {
      setPending(false);
    }
  }

  return <form onSubmit={submit} className="space-y-4">
    <label className="block text-sm font-medium">Mot de passe actuel
      <input className="field mt-1 block w-full" name="currentPassword" type="password" autoComplete="current-password" required />
    </label>
    <label className="block text-sm font-medium">Nouveau mot de passe
      <input className="field mt-1 block w-full" name="newPassword" type="password" autoComplete="new-password" minLength={12} required aria-describedby="password-rule" />
    </label>
    <p id="password-rule" className="text-sm text-[#667085]">12 caractères minimum, dans la limite de 72 octets.</p>
    <label className="block text-sm font-medium">Confirmer le nouveau mot de passe
      <input className="field mt-1 block w-full" name="confirmation" type="password" autoComplete="new-password" minLength={12} required />
    </label>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {saved && <p role="status" className="text-sm text-emerald-800">Votre mot de passe a été modifié.</p>}
    <button disabled={pending} className="action primary" type="submit">{pending ? 'Enregistrement…' : 'Enregistrer'}</button>
  </form>;
}
