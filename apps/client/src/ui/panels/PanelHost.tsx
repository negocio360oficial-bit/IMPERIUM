import { useGame } from '../../state/gameStore';
import { BuildingPanel } from './BuildingPanel';
import { BuildList } from './BuildList';
import { ArmyPanel, ResearchPanel } from './MilitaryPanels';
import { ProfilePanel, QuestsPanel } from './ProgressPanels';
import { EventsModal, NotificationsPanel, ResourcePanel, SettingsPanel } from './MiscPanels';

export function PanelHost() {
  const panel = useGame((st) => st.panel);
  const ready = useGame((st) => !!st.city && !!st.player && !!st.world);
  if (!panel || !ready) return null;
  switch (panel.kind) {
    case 'building':
      return <BuildingPanel key={panel.type} type={panel.type} />;
    case 'build':
      return <BuildList mode="build" />;
    case 'upgrade':
      return <BuildList mode="upgrade" />;
    case 'events':
      return <EventsModal id={panel.id} />;
    case 'settings':
      return <SettingsPanel />;
    case 'notifications':
      return <NotificationsPanel />;
    case 'resource':
      return <ResourcePanel resKey={panel.key} />;
    case 'profile':
      return <ProfilePanel />;
    case 'quests':
      return <QuestsPanel />;
    case 'research':
      return <ResearchPanel />;
    case 'army':
      return <ArmyPanel />;
  }
}
