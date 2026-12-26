import { requestStaffOtp, verifyStaffOtp, type OtpChallenge } from '@distributor/api-client';
import { OtpVerifyForm } from '@distributor/ui';
import { useTranslation } from 'react-i18next';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { useCompleteSignIn } from '../../auth/use-complete-sign-in';

interface VerifyState {
  phone?: string;
  challenge?: OtpChallenge;
}

/** DW-AUTH-07 step 2 (`/login/phone/verify`): code entry with resend countdown. */
export function PhoneVerifyPage() {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const completeSignIn = useCompleteSignIn();
  const { phone, challenge } = (location.state ?? {}) as VerifyState;

  if (!phone || !challenge) return <Navigate to={`/login/phone${location.search}`} replace />;

  return (
    <div className="grid gap-4">
      <h1 className="text-xl font-semibold">{t('auth.verifyTitle')}</h1>
      <OtpVerifyForm
        phone={phone}
        challenge={challenge}
        onVerify={async (challengeId, code) => {
          const response = await verifyStaffOtp({ challengeId, code });
          completeSignIn(response.data);
        }}
        onResend={async () => (await requestStaffOtp({ phone })).data}
        onRestart={(message) =>
          void navigate(`/login/phone${location.search}`, {
            replace: true,
            state: { phone, message },
          })
        }
      />
    </div>
  );
}
