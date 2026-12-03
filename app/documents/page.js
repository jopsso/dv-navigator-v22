'use client';

import DocumentsVault from '../components/DocumentsVault';
import './documents-vault.css';

export default function DocumentsPage() {
  return (
    <div className="fullscreen-wizard service-workspace service-workspace--documents">
      <DocumentsVault />
    </div>
  );
}
