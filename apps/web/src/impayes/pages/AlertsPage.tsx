import { useNavigate } from 'react-router-dom';
import { RefreshCw, Eye, CalendarClock } from 'lucide-react';
import { useAlerts } from '../hooks/useAlerts';
import type { Rappel } from '../types';
import { cn } from '../utils';
import {
  Card, Table, Thead, Tbody, Tr, Th, Td, Badge, Button, EmptyState,
  PageSpinner, PageHeader,
} from '../components/ui';

export default function AlertsPage() {
  const { rappels, rappelsPasses = [], loading, refresh } = useAlerts(true);

  return (
    <div className="space-y-5 pb-8">
      <PageHeader
        title="Alertes"
        actions={
          <Button onClick={() => refresh()} loading={loading}>
            <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} />
            Actualiser
          </Button>
        }
      />

      {loading ? (
        <PageSpinner label="Chargement des alertes..." />
      ) : (
        <>
          <Card padding="none" className="overflow-hidden border-gray-200/80 shadow-sm">
            <div className="flex items-center gap-3 border-b border-amber-100 bg-amber-50/50 px-6 py-4">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white text-warning-600 shadow-xs"><CalendarClock className="h-5 w-5" /></div>
              <h2 className="text-lg font-semibold text-gray-900">Relances du jour</h2>
              <Badge tone="warning">{rappels.length}</Badge>
            </div>
            {rappels.length === 0
              ? <EmptyState icon={<CalendarClock className="h-6 w-6 text-success-600" />} title="Aucune relance prévue aujourd’hui" />
              : <RappelsTable rappels={rappels} />}
          </Card>
          {rappelsPasses.length > 0 && (
            <Card padding="none" className="overflow-hidden border-gray-200/80 shadow-sm">
              <div className="border-b border-gray-100 bg-gray-50 px-6 py-4">
                <h2 className="text-lg font-semibold text-gray-900">Relances passées</h2>
              </div>
              <RappelsTable rappels={rappelsPasses} />
            </Card>
          )}
        </>
      )}
    </div>
  );
}

function RappelsTable({ rappels }: { rappels: Rappel[] }) {
  const navigate = useNavigate();

  return (
    <Table>
      <Thead className="sticky top-0 z-10"><tr><Th>Partenaire</Th><Th>Action</Th><Th>Date de relance</Th><Th>Commercial</Th><Th></Th></tr></Thead>
      <Tbody>
        {rappels.map((d) => (
          <Tr key={d.action_id} className="cursor-pointer hover:bg-gray-50" onClick={() => navigate(`/impayes/dossiers/${d.id}`)}>
            <Td className="font-semibold text-gray-950">{d.nom_tire}</Td>
            <Td className="max-w-[320px] truncate" title={d.action_contenu}>{d.action_contenu}</Td>
            <Td className="whitespace-nowrap">{new Date(d.date_rappel).toLocaleDateString('fr-FR', { timeZone: 'UTC' })}</Td>
            <Td>{d.commercial_nom || '-'}</Td>
            <Td>
              <Button variant="secondary" size="sm" onClick={(event) => {
                event.stopPropagation();
                navigate(`/impayes/dossiers/${d.id}`);
              }}><Eye className="h-3.5 w-3.5" />Voir</Button>
            </Td>
          </Tr>
        ))}
      </Tbody>
    </Table>
  );
}
