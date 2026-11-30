import { BuildScreen } from './screens/BuildScreen';
import { DesignKit } from './screens/DesignKit';
import { GlobeScreen } from './screens/GlobeScreen';

export default function App() {
  const params = new URLSearchParams(window.location.search);

  // Старые экраны спрятаны, но не удалены.
  if (params.has('build')) {
    return <BuildScreen />;
  }
  if (params.has('kit')) {
    return <DesignKit />;
  }
  return <GlobeScreen />;
}
