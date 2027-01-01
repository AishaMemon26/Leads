import { useRef, useState } from 'react';
import { CheckCircle2, Download, FileSpreadsheet, Upload, X } from 'lucide-react';
import { apiFetch, downloadAuthenticatedFile } from '../lib/api.ts';

interface ImportResult {
  importedCount: number;
  skippedDuplicates: Array<{ rowNumber: number; hospitalName: string; reason: string }>;
  invalidRows: Array<{ rowNumber: number; reason: string }>;
}

interface ImportModalProps {
  onClose: () => void;
  onImported: () => void;
}

export function ImportModal({ onClose, onImported }: ImportModalProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);

  async function handleDownloadTemplate() {
    try {
      await downloadAuthenticatedFile(
        '/api/clients/import-template',
        'TAQVION_IHub_Leads_Template.xlsx',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to download template.');
    }
  }

  function handleFileChange(file: File | null) {
    setError(null);
    setResult(null);
    if (!file) {
      setSelectedFile(null);
      return;
    }
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.xlsx') && !lower.endsWith('.csv')) {
      setError('Please select an Excel (.xlsx) or CSV (.csv) file.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('File size must be under 5 MB.');
      return;
    }
    setSelectedFile(file);
  }

  async function handleImport() {
    if (!selectedFile) return;
    setUploading(true);
    setError(null);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Could not read file.'));
        reader.readAsDataURL(selectedFile);
      });

      const res = await apiFetch<ImportResult>('/api/clients/import', {
        method: 'POST',
        body: JSON.stringify({
          fileName: selectedFile.name,
          fileBase64: base64,
        }),
      });
      setResult(res);
      if (res.importedCount > 0) {
        onImported();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-[#020B2D]/50 flex items-center justify-center p-4">
      <div className="bg-white rounded-xl border border-[#DCE6F2] max-w-xl w-full overflow-hidden flex flex-col max-h-[90vh]">
        <div className="px-6 py-4 border-b border-[#E6EEF7] flex items-center justify-between">
          <div>
            <h2 className="font-display text-lg font-bold text-[#020B2D]">Bulk Import Clients</h2>
            <p className="text-[12.5px] text-[#52647C]">
              Upload an Excel (.xlsx) or CSV file with automatic duplicate prevention.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close import dialog"
            className="p-2 rounded-lg text-[#52647C] hover:text-[#020B2D] hover:bg-[#F0F5FA] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5 overflow-y-auto">
          <div className="flex items-center justify-between gap-3 p-4 rounded-lg bg-[#F4F8FC] border border-[#DCE6F2]">
            <div className="flex items-center gap-3 min-w-0">
              <FileSpreadsheet className="w-5 h-5 text-[#020B2D] shrink-0" />
              <div className="min-w-0">
                <div className="text-[13px] font-semibold text-[#020B2D]">Official Excel Template</div>
                <div className="text-[12px] text-[#52647C]">Includes all I-Hub fields and allowed values.</div>
              </div>
            </div>
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="h-8 px-3 rounded-lg border border-[#CFDCEB] bg-white hover:bg-[#F0F5FA] text-[#020B2D] text-[12px] font-medium inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Template</span>
            </button>
          </div>

          <div
            onClick={() => fileRef.current?.click()}
            className="border-2 border-dashed border-[#C7D7EA] hover:border-[#0095B8] bg-[#F9FBFD] rounded-xl p-8 text-center cursor-pointer transition-colors"
          >
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.csv"
              className="hidden"
              onChange={(e) => handleFileChange(e.target.files?.[0] || null)}
            />
            <Upload className="w-7 h-7 text-[#52647C] mx-auto mb-2.5" />
            {selectedFile ? (
              <div>
                <div className="text-[14px] font-semibold text-[#020B2D]">{selectedFile.name}</div>
                <div className="text-[12px] text-[#647690] mt-1 tabular-nums">
                  {(selectedFile.size / 1024).toFixed(1)} KB · Click to choose a different file
                </div>
              </div>
            ) : (
              <div>
                <div className="text-[14px] font-semibold text-[#020B2D]">Choose Excel (.xlsx) or CSV file</div>
                <div className="text-[12px] text-[#647690] mt-1">Maximum 5 MB · Up to 500 rows per upload</div>
              </div>
            )}
          </div>

          {error && (
            <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-[13px] text-red-800">
              {error}
            </div>
          )}

          {result && (
            <div className="p-4 rounded-xl border border-[#DCE6F2] bg-[#F9FBFD] space-y-3 text-[13px]">
              <div className="flex items-center gap-2 font-semibold text-[#067647]">
                <CheckCircle2 className="w-4 h-4" />
                <span>Imported {result.importedCount} client records into PostgreSQL</span>
              </div>
              {result.skippedDuplicates.length > 0 && (
                <div>
                  <div className="font-medium text-amber-800 mb-1">
                    Skipped {result.skippedDuplicates.length} duplicate row(s):
                  </div>
                  <ul className="space-y-1 text-[12px] text-[#52647C] max-h-28 overflow-y-auto pl-4 list-disc">
                    {result.skippedDuplicates.map((d, i) => (
                      <li key={i}>
                        Row {d.rowNumber} ({d.hospitalName}): {d.reason}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {result.invalidRows.length > 0 && (
                <div>
                  <div className="font-medium text-red-800 mb-1">
                    Skipped {result.invalidRows.length} invalid row(s):
                  </div>
                  <ul className="space-y-1 text-[12px] text-red-700 max-h-28 overflow-y-auto pl-4 list-disc">
                    {result.invalidRows.map((d, i) => (
                      <li key={i}>
                        Row {d.rowNumber}: {d.reason}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-[#E6EEF7] bg-[#F9FBFD] flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 rounded-lg border border-[#CFDCEB] bg-white text-[#020B2D] text-[13px] font-medium cursor-pointer"
          >
            {result ? 'Done' : 'Cancel'}
          </button>
          {!result && (
            <button
              type="button"
              disabled={!selectedFile || uploading}
              onClick={handleImport}
              className="h-9 px-5 rounded-lg bg-[#020B2D] hover:bg-[#0A1845] disabled:opacity-50 text-white text-[13px] font-semibold cursor-pointer"
            >
              {uploading ? 'Validating & Importing…' : 'Start Import'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
