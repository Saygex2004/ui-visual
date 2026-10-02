// The changelog, opened from the user menu: the whole list, on its own page.
import { BachecaPanel } from './BachecaPanel.js';

export function ChangelogPage() {
  return (
    <div className="bacheca-pagina">
      <BachecaPanel tipo="changelog" pagina />
    </div>
  );
}
