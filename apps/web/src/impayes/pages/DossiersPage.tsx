import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { formatMontant, formatDate, joursDepuis, getPorteur, cn } from '../utils';
import type { Dossier } from '../types';
import {
  Card, Table, Thead, Tbody, Tr, Th, Td, Badge, StatusBadge, Button, Input, Select,
  Textarea, Modal, Pagination, EmptyState, PageSpinner, PageHeader,
} from '../components/ui';
import {
  Search, Plus, Filter, Download, Eye, Pencil, X, ArrowUpDown, FolderOpen, Upload,
  Database,
} from 'lucide-react';

const EMPTY_FORM = {
  date_facture: '', date_echeance: '',
  banque: '', montant: '', type_valeur: 'CHQ', numero_valeur: '',
  nom_tire: '', porteur: '', relation: 'CD', observations: '', statut: 'Attente retour du client',
};

export default function DossiersPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [dossiers, setDossiers] = useState<Dossier[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [sortField, setSortField] = useState<'date_facture' | 'date_echeance'>('date_facture');
  const [sortOrder, setSortOrder] = useState<'DESC' | 'ASC'>('DESC');

  const [commerciaux, setCommerciaux] = useState<{ id: string; nom: string }[]>([]);
  const [banques, setBanques] = useState<string[]>([]);
  const [statuts, setStatuts] = useState<string[]>([]);
  const [partenaires, setPartenaires] = useState<string[]>([]);

  const [showForm, setShowForm] = useState(false);
  const [editDossier, setEditDossier] = useState<Dossier | null>(null);
  const [createForm, setCreateForm] = useState(EMPTY_FORM);
  const [createLoading, setCreateLoading] = useState(false);

  const [showImport, setShowImport] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importLoading, setImportLoading] = useState(false);
  const [importResult, setImportResult] = useState<any>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api.getErpFilters().then((data) => {
      setCommerciaux(data.commerciaux);
      setBanques(data.banques);
      setStatuts(data.statuts);
      setPartenaires(data.partenaires);
    }).catch(() => {
      setCommerciaux([]);
      setBanques([]);
      setStatuts([]);
      setPartenaires([]);
    });
  }, []);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const params: Record<string, string> = {
        page: String(page),
        limit: '15',
        search,
        sort: sortField,
        order: sortOrder,
        ...filters,
      };
      const res = await api.getDossiers(params);
      setDossiers(res.dossiers);
      setTotal(res.total);
      setTotalPages(res.totalPages);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [page, search, filters, sortField, sortOrder]);

  useEffect(() => { loadData(); }, [loadData]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const openNewDossier = () => {
    setEditDossier(null);
    setCreateForm({ ...EMPTY_FORM, statut: statuts[0] || EMPTY_FORM.statut });
    setShowForm(true);
  };

  const openEditDossier = (d: Dossier) => {
    setEditDossier(d);
    setCreateForm({
      date_facture: d.date_facture?.slice(0, 10) || '',
      date_echeance: d.date_echeance?.slice(0, 10) || '',
      banque: d.banque,
      montant: String(d.montant),
      type_valeur: d.type_valeur,
      numero_valeur: d.numero_valeur,
      nom_tire: d.nom_tire,
      porteur: d.porteur || getPorteur(d.nom_tire, d.relation).replace('-', ''),
      relation: d.relation,
      observations: d.observations || '',
      statut: d.statut,
    });
    setShowForm(true);
  };

  const closeForm = () => {
    setShowForm(false);
    setEditDossier(null);
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setCreateLoading(true);
      const payload = {
        ...createForm,
        montant: parseFloat(createForm.montant),
        date_facture: createForm.date_facture || null,
        date_echeance: createForm.date_echeance || null,
      };
      if (editDossier) {
        await api.updateDossier(editDossier.id, payload);
      } else {
        await api.createDossier(payload);
      }
      closeForm();
      setCreateForm(EMPTY_FORM);
      loadData();
    } catch (err: any) {
      alert(err.message || (editDossier ? 'Erreur de modification' : 'Erreur de creation'));
    } finally {
      setCreateLoading(false);
    }
  };

  const handleExport = async () => {
    try {
      const blob = await api.exportExcel({ ...filters, search });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'impayes_export.xlsx';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      alert(err.message || 'Erreur export');
    }
  };

  const handleImport = async () => {
    if (!importFile) return;
    try {
      setImportLoading(true);
      setImportResult(null);
      const result = await api.importExcel(importFile);
      setImportResult(result);
      setImportFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      loadData();
    } catch (err: any) {
      alert(err.message || "Erreur lors de l'import");
    } finally {
      setImportLoading(false);
    }
  };

  const openImport = () => {
    setImportResult(null);
    setImportFile(null);
    setShowImport(true);
  };

  const closeImport = () => {
    setShowImport(false);
    setImportResult(null);
    setImportFile(null);
  };

  const setFilter = (key: string, value: string) => {
    const next = { ...filters };
    if (value) next[key] = value;
    else delete next[key];
    setFilters(next);
    setPage(1);
  };

  const clearFilters = () => {
    setFilters({});
    setSearch('');
    setSearchInput('');
    setPage(1);
  };

  const toggleSort = (field: 'date_facture' | 'date_echeance') => {
    if (sortField === field) {
      setSortOrder(sortOrder === 'DESC' ? 'ASC' : 'DESC');
    } else {
      setSortField(field);
      setSortOrder('DESC');
    }
    setPage(1);
  };

  const hasFilters = Object.keys(filters).length > 0 || search.length > 0;
  const activeFilterCount = Object.keys(filters).length + (search ? 1 : 0);
  return (
    <div className="space-y-5 pb-8">
      <PageHeader
        title="Dossiers Impayés"
        subtitle={`${total} dossier(s) au total`}
        actions={(
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="info" className="gap-1.5 px-3 py-1.5"><Database className="h-3.5 w-3.5" />Source OpenPROD</Badge>
            <Button variant="secondary" onClick={handleExport}><Download className="h-4 w-4" />Exporter Excel</Button>
          </div>
        )}
      />

      <Card padding="sm" className="border-gray-200/80 shadow-sm">
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="flex-1">
            <Input
              name="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Rechercher par partenaire, numéro, banque..."
              icon={<Search className="w-4 h-4" />}
            />
          </div>
          <Button
            variant={showFilters ? 'secondary' : 'outline'}
            className={showFilters ? 'bg-brand-50 text-brand-700' : ''}
            onClick={() => setShowFilters(!showFilters)}
          >
            <Filter className="w-4 h-4" />
            <span className="hidden sm:inline">Filtres</span>
            {activeFilterCount > 0 && <Badge tone="brand">{activeFilterCount}</Badge>}
          </Button>
          <Button
            variant="outline"
            onClick={() => toggleSort('date_echeance')}
            title="Trier par date d’échéance"
          >
            <ArrowUpDown className="w-4 h-4" />
            <span className="hidden sm:inline">
              Échéance {sortField === 'date_echeance' && (sortOrder === 'DESC' ? '↓' : '↑')}
            </span>
          </Button>
          {hasFilters && (
            <Button variant="danger" onClick={clearFilters}>
              <X className="w-4 h-4" />
            </Button>
          )}
        </div>

        {showFilters && (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3 mt-3 pt-3 border-t border-gray-100">
            <Select
              label="Partenaire"
              value={filters.nom_tire || ''}
              onChange={(e) => setFilter('nom_tire', e.target.value)}
            >
              <option value="">Tous les partenaires</option>
              {partenaires.map((partenaire) => (
                <option key={partenaire} value={partenaire}>{partenaire}</option>
              ))}
            </Select>
            <Select
              label="Commercial"
              value={filters.commercial_id || ''}
              onChange={(e) => setFilter('commercial_id', e.target.value)}
            >
              <option value="">Tous les commerciaux</option>
              {commerciaux.map((c) => (
                <option key={c.id} value={c.id}>{c.nom}</option>
              ))}
            </Select>
            <Select
              label="Statut"
              value={filters.statut || ''}
              onChange={(e) => setFilter('statut', e.target.value)}
            >
              <option value="">Tous les statuts</option>
              {statuts.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </Select>
            <Select
              label="Banque"
              value={filters.banque || ''}
              onChange={(e) => setFilter('banque', e.target.value)}
            >
              <option value="">Toutes les banques</option>
              {banques.map((b) => (
                <option key={b} value={b}>{b}</option>
              ))}
            </Select>
            <Select
              label="Relation"
              value={filters.relation || ''}
              onChange={(e) => setFilter('relation', e.target.value)}
            >
              <option value="">Toutes les relations</option>
              <option value="CD">Client Direct (CD)</option>
              <option value="CDC">Client de Client (CDC)</option>
            </Select>
          </div>
        )}

        {hasFilters && (
          <div className="flex flex-wrap gap-2 mt-2 pt-2 border-t border-gray-100">
            {filters.commercial_id && (
              <Badge tone="brand">
                Commercial: {commerciaux.find((c) => c.id === filters.commercial_id)?.nom}
                <button onClick={() => setFilter('commercial_id', '')} className="hover:opacity-70">
                  <X className="w-3 h-3" />
                </button>
              </Badge>
            )}
            {filters.statut && (
              <Badge tone="info">
                Statut: {filters.statut}
                <button onClick={() => setFilter('statut', '')} className="hover:opacity-70">
                  <X className="w-3 h-3" />
                </button>
              </Badge>
            )}
            {filters.banque && (
              <Badge tone="success">
                Banque: {filters.banque}
                <button onClick={() => setFilter('banque', '')} className="hover:opacity-70">
                  <X className="w-3 h-3" />
                </button>
              </Badge>
            )}
            {filters.relation && (
              <Badge tone="neutral">
                Relation: {filters.relation}
                <button onClick={() => setFilter('relation', '')} className="hover:opacity-70">
                  <X className="w-3 h-3" />
                </button>
              </Badge>
            )}
          </div>
        )}
      </Card>

      <Card padding="none" className="overflow-hidden border-gray-200/80 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 bg-gray-50/70 px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-gray-950">Résultats</h2>
            <p className="text-xs text-gray-500">
              {total > 0 ? `${(page - 1) * 15 + 1}–${Math.min(page * 15, total)} sur ${total}` : 'Aucun dossier'}
            </p>
          </div>
          {hasFilters && (
            <button onClick={clearFilters} className="text-xs font-medium text-brand-600 hover:text-brand-700">
              Réinitialiser les filtres
            </button>
          )}
        </div>
        {loading ? (
          <PageSpinner label="Chargement des dossiers..." />
        ) : dossiers.length === 0 ? (
          <EmptyState icon={<FolderOpen className="w-6 h-6" />} title="Aucun dossier trouvé" />
        ) : (
          <>
          <div className="divide-y divide-gray-100 md:hidden">
            {dossiers.map((d) => {
              const days = joursDepuis(d.date_echeance || d.date_saisie);
              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => navigate(`/impayes/dossiers/${d.id}`)}
                  className="block w-full px-4 py-4 text-left transition active:bg-brand-50"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-gray-950">{d.nom_tire}</p>
                      <p className="mt-1 truncate font-mono text-[11px] text-gray-500">{d.numero_valeur}</p>
                    </div>
                    <StatusBadge statut={d.statut} />
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                    <div><span className="block text-gray-400">Total</span><span className="font-mono font-bold text-gray-900">{formatMontant(d.total ?? d.montant)}</span></div>
                    <div><span className="block text-gray-400">Solde impayé</span><span className="font-mono font-bold text-gray-900">{formatMontant(d.montant)}</span></div>
                    <div><span className="block text-gray-400">Banque</span><span className="font-medium text-gray-700">{d.banque}</span></div>
                    <div><span className="block text-gray-400">Commercial</span><span className="font-medium text-gray-700">{d.commercial_nom || '-'}</span></div>
                    <div><span className="block text-gray-400">Date / retard</span><span className={cn('font-semibold', days >= 30 ? 'text-red-600' : days >= 7 ? 'text-amber-600' : 'text-gray-700')}>{d.date_facture ? formatDate(d.date_facture) : '-'} · {days}j</span></div>
                  </div>
                </button>
              );
            })}
          </div>
          <div className="hidden md:block">
          <Table>
            <Thead className="sticky top-0 z-10 bg-gray-50/95 backdrop-blur">
              <tr>
                <Th aria-sort={sortField === 'date_facture' ? (sortOrder === 'ASC' ? 'ascending' : 'descending') : 'none'}>
                  <button type="button" className="inline-flex items-center gap-1 hover:text-brand-700" onClick={() => toggleSort('date_facture')}>
                    Date de facture
                    <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                    <span aria-hidden="true">{sortField === 'date_facture' && (sortOrder === 'DESC' ? '↓' : '↑')}</span>
                  </button>
                </Th>
                <Th aria-sort={sortField === 'date_echeance' ? (sortOrder === 'ASC' ? 'ascending' : 'descending') : 'none'}>
                  <button type="button" className="inline-flex items-center gap-1 hover:text-brand-700" onClick={() => toggleSort('date_echeance')}>
                    Échéance
                    <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                    <span aria-hidden="true">{sortField === 'date_echeance' && (sortOrder === 'DESC' ? '↓' : '↑')}</span>
                  </button>
                </Th>
                <Th>Banque</Th>
                <Th align="right">Total</Th>
                <Th align="right">Solde impayé</Th>
                <Th>Val</Th>
                <Th>N Valeur</Th>
                <Th>Partenaire</Th>
                <Th className="hidden xl:table-cell">Porteur</Th>
                <Th className="hidden xl:table-cell">Relation</Th>
                <Th>Commercial</Th>
                <Th>Statut</Th>
                <Th align="center">Jours</Th>
                <Th align="center">Actions</Th>
              </tr>
            </Thead>
            <Tbody>
              {dossiers.map((d) => (
                <Tr
                  key={d.id}
                  role="link"
                  tabIndex={0}
                  aria-label={`Ouvrir le dossier ${d.numero_valeur}`}
                  className="group cursor-pointer focus:outline-none hover:bg-brand-50/40 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500"
                  onClick={() => navigate(`/impayes/dossiers/${d.id}`)}
                  onKeyDown={(event) => {
                    if (event.target !== event.currentTarget) return;
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      navigate(`/impayes/dossiers/${d.id}`);
                    }
                  }}
                >
                  <Td>{d.date_facture ? formatDate(d.date_facture) : '-'}</Td>
                  <Td>{d.date_echeance ? formatDate(d.date_echeance) : '-'}</Td>
                  <Td className="font-medium">{d.banque}</Td>
                  <Td align="right" className="font-mono">{formatMontant(d.total ?? d.montant)}</Td>
                  <Td align="right" className="font-mono">{formatMontant(d.montant)}</Td>
                  <Td>
                    <Badge
                      tone="brand"
                      pill={false}
                      className={d.type_valeur === 'LCN' ? 'bg-violet-100 text-violet-700' : ''}
                    >
                      {d.type_valeur}
                    </Badge>
                  </Td>
                  <Td className="font-mono text-xs">{d.numero_valeur}</Td>
                  <Td className="max-w-[220px] truncate font-semibold text-gray-950 group-hover:text-brand-700">{d.nom_tire}</Td>
                  <Td
                    className="hidden max-w-[180px] truncate font-medium text-gray-700 xl:table-cell"
                    title={d.porteur || getPorteur(d.nom_tire, d.relation)}
                  >
                    {d.porteur || getPorteur(d.nom_tire, d.relation)}
                  </Td>
                  <Td className="hidden text-gray-600 xl:table-cell">{d.relation === 'CD' ? 'CD' : 'CDC'}</Td>
                  <Td className="text-gray-600 max-w-[150px] truncate">{d.commercial_nom || '-'}</Td>
                  <Td><StatusBadge statut={d.statut} /></Td>
                  <Td align="center">
                    <span
                      className={cn(
                        'text-xs font-semibold px-2 py-0.5 rounded-md inline-block',
                        joursDepuis(d.date_echeance || d.date_saisie) >= 30
                          ? 'bg-red-50 text-red-700 border border-red-200'
                          : joursDepuis(d.date_echeance || d.date_saisie) >= 7
                          ? 'bg-amber-50 text-amber-700 border border-amber-200'
                          : 'bg-gray-100 text-gray-700'
                      )}
                    >
                      {joursDepuis(d.date_echeance || d.date_saisie)}j
                    </span>
                  </Td>
                  <Td align="center">
                    <div className="flex items-center justify-center gap-1">
                      <button
                        onClick={(event) => {
                          event.stopPropagation();
                          navigate(`/impayes/dossiers/${d.id}`);
                        }}
                        className="rounded-lg border border-transparent p-1.5 text-brand-600 transition hover:border-brand-100 hover:bg-white hover:shadow-xs"
                        title="Voir le dossier"
                      >
                        <Eye className="w-4 h-4" />
                      </button>
                    </div>
                  </Td>
                </Tr>
              ))}
            </Tbody>
          </Table>
          </div>
          </>
        )}

        <Pagination page={page} totalPages={totalPages} onChange={setPage} />
      </Card>

      <Modal open={showForm} onClose={closeForm} title={editDossier ? 'Modifier le dossier' : 'Nouveau dossier'}>
        <form onSubmit={handleSubmitForm} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Date de facture"
              type="date"
              value={createForm.date_facture}
              onChange={(e) => setCreateForm({ ...createForm, date_facture: e.target.value })}
            />
            <Input
              label="Date d'échéance"
              type="date"
              value={createForm.date_echeance}
              onChange={(e) => setCreateForm({ ...createForm, date_echeance: e.target.value })}
            />
            <Select
              label="Banque *"
              value={createForm.banque}
              onChange={(e) => setCreateForm({ ...createForm, banque: e.target.value })}
              required
            >
              <option value="">-- Choisir --</option>
              {banques.map((b) => (
                <option key={b} value={b}>{b}</option>
              ))}
            </Select>
            <Input
              label="Montant *"
              type="number"
              step="0.01"
              value={createForm.montant}
              onChange={(e) => setCreateForm({ ...createForm, montant: e.target.value })}
              required
            />
            <Select
              label="Type de valeur *"
              value={createForm.type_valeur}
              onChange={(e) => setCreateForm({ ...createForm, type_valeur: e.target.value })}
            >
              <option value="CHQ">Cheque (CHQ)</option>
              <option value="LCN">Lettre de change (LCN)</option>
            </Select>
            <Input
              label="N Valeur *"
              value={createForm.numero_valeur}
              onChange={(e) => setCreateForm({ ...createForm, numero_valeur: e.target.value })}
              required
            />
            <div className="sm:col-span-2">
              <Input
                label="Partenaire *"
                list="partenaires-reference"
                value={createForm.nom_tire}
                onChange={(e) => setCreateForm({ ...createForm, nom_tire: e.target.value })}
                required
              />
              <datalist id="partenaires-reference">
                {partenaires.map((partenaire) => <option key={partenaire} value={partenaire} />)}
              </datalist>
            </div>
            <Select
              label="Relation"
              value={createForm.relation}
              onChange={(e) => setCreateForm({ ...createForm, relation: e.target.value })}
            >
              <option value="CD">Client Direct (CD)</option>
              <option value="CDC">Client de Client (CDC)</option>
            </Select>
            <Input
              label="Porteur"
              value={createForm.porteur}
              onChange={(e) => setCreateForm({ ...createForm, porteur: e.target.value })}
              placeholder="Ex. LAABIDI"
            />
            <Select
              label="Statut"
              value={createForm.statut}
              onChange={(e) => setCreateForm({ ...createForm, statut: e.target.value })}
            >
              {statuts.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </Select>
            <div className="sm:col-span-2">
              <Textarea
                label="Observations"
                value={createForm.observations}
                onChange={(e) => setCreateForm({ ...createForm, observations: e.target.value })}
                rows={2}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={closeForm}>
              Annuler
            </Button>
            <Button type="submit" loading={createLoading}>
              {createLoading
                ? (editDossier ? 'Enregistrement...' : 'Creation...')
                : (editDossier ? 'Enregistrer' : 'Créer le dossier')}
            </Button>
          </div>
        </form>
      </Modal>
      <Modal open={showImport} onClose={closeImport} title="Importer un fichier Excel">
        <div className="space-y-4">
          <p className="text-sm text-gray-600">
            Sélectionnez un fichier Excel (.xlsx, .xls) contenant les dossiers à importer.
            Les colonnes acceptées: Date, BQ, Mt, Val, N Val, Partenaire, Porteur, Relation, Com, Statut, etc.
          </p>
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={(e) => setImportFile(e.target.files?.[0] || null)}
            className="block w-full text-sm text-gray-700 file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-sm file:font-semibold file:bg-brand-50 file:text-brand-700 hover:file:bg-brand-100 file:cursor-pointer"
          />
          {importResult && (
            <div className={cn(
              'rounded-lg p-4 text-sm',
              importResult.errors > 0 ? 'bg-amber-50 border border-amber-200' : 'bg-success-50 border border-success-200'
            )}>
              <p className="font-semibold mb-1">{importResult.message}</p>
              <div className="text-gray-600 space-y-1">
                <p>Total lignes : {importResult.total}</p>
                <p>Importés : {importResult.imported}</p>
                <p>Ignorés (doublons/vides) : {importResult.skipped}</p>
                {importResult.errors > 0 && <p>Erreurs : {importResult.errors}</p>}
              </div>
              {importResult.details?.skipped?.length > 0 && (
                <details className="mt-2">
                  <summary className="cursor-pointer text-gray-500 hover:text-gray-700">
                    Voir les lignes ignorées
                  </summary>
                  <div className="mt-1 max-h-40 overflow-y-auto text-xs text-gray-500">
                    {importResult.details.skipped.map((s: any, i: number) => (
                      <p key={i}>Ligne {s.ligne}: {s.numero_valeur ? `${s.numero_valeur} - ` : ''}{s.raison}</p>
                    ))}
                  </div>
                </details>
              )}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={closeImport}>Fermer</Button>
            <Button onClick={handleImport} loading={importLoading} disabled={!importFile || importLoading}>
              <Upload className="w-4 h-4" />
              {importLoading ? 'Import en cours...' : 'Importer'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

