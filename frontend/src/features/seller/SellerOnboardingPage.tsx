import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  ErrorState,
  FormField,
  Input,
  LoadingState,
  Select,
  StatusBadge,
  useToast,
} from '@ops/ui';
import {
  getPublicInvite,
  savePublicOnboardingStep,
  submitPublicOnboarding,
} from '../../services/sellerClient.js';

export function SellerOnboardingPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') ?? '';
  const { pushToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  const [submittedStatus, setSubmittedStatus] = useState<string | null>(null);

  const [inviteCode, setInviteCode] = useState('');
  const [stores, setStores] = useState<Array<{ id: string; code: string; name: string; city: string; slaMinutes: number }>>([]);
  const [categories, setCategories] = useState<Array<{ id: string; level: number; name: string }>>([]);

  // Step 1: Account
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');

  // Step 2: Company
  const [legalName, setLegalName] = useState('');
  const [companyType, setCompanyType] = useState<'proprietorship' | 'partnership' | 'llp' | 'pvt_ltd' | 'other'>('pvt_ltd');
  const [registeredAddress, setRegisteredAddress] = useState('');
  const [gstin, setGstin] = useState('');
  const [pan, setPan] = useState('');
  const [fssaiNumber, setFssaiNumber] = useState('');
  const [fssaiExpiry, setFssaiExpiry] = useState('2028-12-31');
  const [signatory, setSignatory] = useState('');

  // Step 3: Bank
  const [accountHolder, setAccountHolder] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [confirmAccountNumber, setConfirmAccountNumber] = useState('');
  const [ifsc, setIfsc] = useState('');

  // Step 4-6: Stores, Categories, Contract
  const [selectedStores, setSelectedStores] = useState<string[]>([]);
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [docFilename, setDocFilename] = useState('gst_certificate.pdf');
  const [contractSignatory, setContractSignatory] = useState('');

  useEffect(() => {
    if (!token) {
      setError('Missing invite token in URL.');
      setLoading(false);
      return;
    }
    const run = async () => {
      try {
        setLoading(true);
        const res = await getPublicInvite(token);
        setInviteCode(res.inviteCode);
        setStores(res.activeStores);
        setCategories(res.categories);
        if (res.prefill.companyName) setLegalName(String(res.prefill.companyName));
        if (res.prefill.contactName) setFullName(String(res.prefill.contactName));
        if (res.prefill.email) setEmail(String(res.prefill.email));
        if (res.prefill.phone) setPhone(String(res.prefill.phone));
        if (res.status === 'under_review' || res.status === 'approved') {
          setSubmittedStatus(res.status);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to validate seller invite link.');
      } finally {
        setLoading(false);
      }
    };
    void run();
  }, [token]);

  const handleSave = async (
    stepKey: 'account' | 'company' | 'bank' | 'documents' | 'stores' | 'categories' | 'contract',
    payload: Record<string, unknown>,
    nextIdx?: number,
  ) => {
    try {
      await savePublicOnboardingStep(token, stepKey, payload);
      pushToast({ tone: 'success', title: `Step "${stepKey}" saved` });
      if (nextIdx !== undefined) setStep(nextIdx);
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Validation failed', ...(err instanceof Error ? { description: err.message } : {}) });
    }
  };

  if (loading) return <LoadingState message="Validating seller onboarding link..." />;
  if (error) return <ErrorState title="Invite Error" description={error} />;

  return (
    <div style={{ maxWidth: 880, margin: '32px auto', padding: '0 16px' }}>
      <div className="wk-stack-lg">
        <Card>
          <CardHeader
            title={`Warehouse Kinetics Dark Store — Seller Onboarding (${inviteCode})`}
            description="Complete all 7 steps to submit KYC and start selling across active dark stores."
            actions={<StatusBadge tone={submittedStatus ? 'success' : 'warning'}>{submittedStatus ?? 'In Progress'}</StatusBadge>}
          />
          <CardBody>
            {submittedStatus ? (
              <Alert tone="success" title={`Application Status: ${submittedStatus.toUpperCase()}`}>
                Your onboarding dossier is with the Master Data Admin team for KYC verification. Once approved, sign in on the Seller Portal using your email and password.
              </Alert>
            ) : (
              <div className="wk-stack-lg">
                <div className="wk-stepper">
                  {['1. Account', '2. Company & GSTIN', '3. Bank Details', '4. Documents', '5. Dark Stores', '6. Categories', '7. Contract & Submit'].map(
                    (label, idx) => (
                      <button
                        key={label}
                        type="button"
                        className={`wk-step-btn ${step === idx ? 'wk-step-btn--active' : ''}`}
                        onClick={() => setStep(idx)}
                      >
                        {label}
                      </button>
                    ),
                  )}
                </div>

                {step === 0 && (
                  <div className="wk-stack-lg">
                    <div className="wk-form-grid-2">
                      <FormField id="ob-name" label="Owner Full Name" required>
                        <Input id="ob-name" value={fullName} onChange={(e) => setFullName(e.target.value)} />
                      </FormField>
                      <FormField id="ob-email" label="Work Email" required>
                        <Input id="ob-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
                      </FormField>
                      <FormField id="ob-phone" label="Mobile Phone" required>
                        <Input id="ob-phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
                      </FormField>
                      <FormField id="ob-pwd" label="Password (min 10 chars, 1 number, 1 symbol)" required>
                        <Input id="ob-pwd" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
                      </FormField>
                    </div>
                    <Button variant="primary" onClick={() => void handleSave('account', { fullName, email, phone, password }, 1)}>
                      Save Account & Continue
                    </Button>
                  </div>
                )}

                {step === 1 && (
                  <div className="wk-stack-lg">
                    <div className="wk-form-grid-2">
                      <FormField id="ob-legal" label="Legal Business Name" required>
                        <Input id="ob-legal" value={legalName} onChange={(e) => setLegalName(e.target.value)} />
                      </FormField>
                      <FormField id="ob-type" label="Company Type" required>
                        <Select
                          id="ob-type"
                          value={companyType}
                          onChange={(e) => setCompanyType(e.target.value as typeof companyType)}
                          options={[
                            { value: 'pvt_ltd', label: 'Private Limited' },
                            { value: 'llp', label: 'LLP' },
                            { value: 'partnership', label: 'Partnership' },
                            { value: 'proprietorship', label: 'Proprietorship' },
                            { value: 'other', label: 'Other' },
                          ]}
                        />
                      </FormField>
                      <FormField id="ob-gstin" label="15-Char GSTIN" required>
                        <Input id="ob-gstin" value={gstin} onChange={(e) => setGstin(e.target.value.toUpperCase())} placeholder="29ABCDE1234F1Z5" />
                      </FormField>
                      <FormField id="ob-pan" label="10-Char PAN" required>
                        <Input id="ob-pan" value={pan} onChange={(e) => setPan(e.target.value.toUpperCase())} placeholder="ABCDE1234F" />
                      </FormField>
                      <FormField id="ob-fssai" label="FSSAI Licence (required for food)">
                        <Input id="ob-fssai" value={fssaiNumber} onChange={(e) => setFssaiNumber(e.target.value)} />
                      </FormField>
                      <FormField id="ob-fssai-exp" label="FSSAI Expiry">
                        <Input id="ob-fssai-exp" type="date" value={fssaiExpiry} onChange={(e) => setFssaiExpiry(e.target.value)} />
                      </FormField>
                      <FormField id="ob-addr" label="Registered Address" required>
                        <Input id="ob-addr" value={registeredAddress} onChange={(e) => setRegisteredAddress(e.target.value)} />
                      </FormField>
                      <FormField id="ob-sig" label="Authorised Signatory" required>
                        <Input id="ob-sig" value={signatory} onChange={(e) => setSignatory(e.target.value)} />
                      </FormField>
                    </div>
                    <Button
                      variant="primary"
                      onClick={() =>
                        void handleSave(
                          'company',
                          { legalName, companyType, registeredAddress, gstin, pan, fssaiNumber, fssaiExpiry, signatory },
                          2,
                        )
                      }
                    >
                      Validate GSTIN & Save Company Details
                    </Button>
                  </div>
                )}

                {step === 2 && (
                  <div className="wk-stack-lg">
                    <div className="wk-form-grid-2">
                      <FormField id="ob-ah" label="Account Holder Name" required>
                        <Input id="ob-ah" value={accountHolder} onChange={(e) => setAccountHolder(e.target.value)} />
                      </FormField>
                      <FormField id="ob-ifsc" label="IFSC Code" required>
                        <Input id="ob-ifsc" value={ifsc} onChange={(e) => setIfsc(e.target.value.toUpperCase())} placeholder="HDFC0001234" />
                      </FormField>
                      <FormField id="ob-ac1" label="Account Number" required>
                        <Input id="ob-ac1" type="password" value={accountNumber} onChange={(e) => setAccountNumber(e.target.value)} />
                      </FormField>
                      <FormField id="ob-ac2" label="Confirm Account Number" required>
                        <Input id="ob-ac2" value={confirmAccountNumber} onChange={(e) => setConfirmAccountNumber(e.target.value)} />
                      </FormField>
                    </div>
                    <Button
                      variant="primary"
                      onClick={() => void handleSave('bank', { accountHolder, accountNumber, confirmAccountNumber, ifsc }, 3)}
                    >
                      Save Bank Account & Continue
                    </Button>
                  </div>
                )}

                {step === 3 && (
                  <div className="wk-stack-lg">
                    <FormField id="ob-doc" label="Primary KYC File Reference">
                      <Input id="ob-doc" value={docFilename} onChange={(e) => setDocFilename(e.target.value)} />
                    </FormField>
                    <Button
                      variant="primary"
                      onClick={() =>
                        void handleSave(
                          'documents',
                          {
                            documents: [
                              { docType: 'gst_certificate', fileName: docFilename },
                              { docType: 'pan_card', fileName: 'pan_card.pdf' },
                            ],
                          },
                          4,
                        )
                      }
                    >
                      Save Documents & Continue
                    </Button>
                  </div>
                )}

                {step === 4 && (
                  <div className="wk-stack-lg">
                    <div className="wk-badge-row">
                      {stores.map((s) => {
                        const checked = selectedStores.includes(s.id);
                        return (
                          <Button
                            key={s.id}
                            variant={checked ? 'primary' : 'secondary'}
                            onClick={() =>
                              setSelectedStores(checked ? selectedStores.filter((id) => id !== s.id) : [...selectedStores, s.id])
                            }
                          >
                            {s.code} — {s.name} ({s.city}) {checked ? '✓' : ''}
                          </Button>
                        );
                      })}
                    </div>
                    <Button variant="primary" onClick={() => void handleSave('stores', { storeIds: selectedStores }, 5)}>
                      Save Selected Dark Stores
                    </Button>
                  </div>
                )}

                {step === 5 && (
                  <div className="wk-stack-lg">
                    <div className="wk-badge-row">
                      {categories.map((c) => {
                        const checked = selectedCategories.includes(c.id);
                        return (
                          <Button
                            key={c.id}
                            size="sm"
                            variant={checked ? 'primary' : 'secondary'}
                            onClick={() =>
                              setSelectedCategories(
                                checked ? selectedCategories.filter((id) => id !== c.id) : [...selectedCategories, c.id],
                              )
                            }
                          >
                            L{c.level} {c.name} {checked ? '✓' : ''}
                          </Button>
                        );
                      })}
                    </div>
                    <Button variant="primary" onClick={() => void handleSave('categories', { categoryIds: selectedCategories }, 6)}>
                      Save Categories & Continue
                    </Button>
                  </div>
                )}

                {step === 6 && (
                  <div className="wk-stack-lg">
                    <FormField id="ob-csig" label="Digital Signatory Name (Commission & SLA Terms)">
                      <Input id="ob-csig" value={contractSignatory} onChange={(e) => setContractSignatory(e.target.value)} />
                    </FormField>
                    <Button
                      variant="primary"
                      onClick={async () => {
                        try {
                          await savePublicOnboardingStep(token, 'contract', {
                            accepted: true,
                            signatoryName: contractSignatory || signatory || fullName || 'Authorised Signatory',
                          });
                          const res = await submitPublicOnboarding(token);
                          setSubmittedStatus(res.onboardingStatus);
                          pushToast({ tone: 'success', title: 'Application submitted for MDA review' });
                        } catch (err) {
                          pushToast({
                            tone: 'danger',
                            title: 'Submit failed',
                            ...(err instanceof Error ? { description: err.message } : {}),
                          });
                        }
                      }}
                    >
                      Digitally Sign Contract & Submit for Review
                    </Button>
                  </div>
                )}
              </div>
            )}
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
