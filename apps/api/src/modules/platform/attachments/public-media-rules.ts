import type { PublicMediaRules } from './attachment-registries.js';

// The public rules this module registers itself (P8-RULE-04 · add-attachments-upload design D8 / D10): the company
// logo is always public — the path serves only the live kind-2 row of `companies`, and there is one such row, the
// logo. The employee photo belongs to `people` (it reads `employees`), `services` to add-service-catalogue and
// `site` to add-website-management.
export function registerPublicMediaRules(rules: PublicMediaRules): void {
  rules.register({ entity_type: 'companies', isPublic: () => true });
}
