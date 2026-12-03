'use client';

import DocumentsVault from '../components/DocumentsVault';
import '../components/documents-vault.css';

export default function DocumentsPage() {
  return (
    <div className="fullscreen-wizard service-workspace service-workspace--documents">
      <DocumentsVault />
    </div>
  );
}
