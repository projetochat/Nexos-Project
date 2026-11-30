import {
  automaticAudioTranscriptionEnabled,
  setAutomaticAudioTranscription,
} from "@/lib/automatic-audio-transcription";
import { useSelectorDismiss } from "@/components/trixus-library/use-selector-dismiss";
import { CompanyPlan } from "@/components/company-plan";
import { useQuery } from "@tanstack/react-query";
import {
  ChatDepartmentPreferences,
  type ChatDepartmentPreferencesHandle,
} from "@/components/chat-department-preferences";
import { settingsRestoredMessage } from "@/lib/settings-restored-message";
import { useSidebarHoverPreference } from "@/lib/sidebar-hover-preference";
import { ChoiceIndicator } from "@/components/trixus-library/choice-indicator";
import { ColorInput } from "@/components/trixus-library/color-input";
import { usePhotoCropper } from "@/hooks/use-photo-cropper";
import * as React from "react";
import { createPortal } from "react-dom";
import { createFileRoute } from "@tanstack/react-router";
import {
  SlidersHorizontal,
  Building2,
  CreditCard,
  Info,
  Camera,
  Check,
  Eye,
  EyeOff,
  Image as ImageIcon,
  MoreVertical,
  Paperclip,
  Pencil,
  Palette,
  RotateCcw,
  Search,
  Send,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from "lucide-react";
import { toast } from "sonner";
import { AppShell, PageContainer } from "@/components/app-shell";
import { ConfirmDialog, Modal } from "@/components/trixus-library";
import {
  SectionHeader,
  Card,
  Button,
  Field,
  Input,
  Avatar,
  Badge,
} from "@/components/trixus-library";
import { organizationApi } from "@/lib/trixus-api";
import { ROLE_META } from "@/lib/session";
import {
  capturePresentedSessionUpdater,
  captureUnifiedSessionRequestGuard,
  usePresentedSession as useSession,
} from "@/lib/unified-session-runtime";
import {
  NOTIFICATION_QUEUES,
  inboxNotificationSoundEnabled,
  inboxTagNotificationSoundEnabled,
  inboxNotificationQueues,
  setInboxNotificationQueues,
  setInboxNotificationSoundEnabled,
  setInboxTagNotificationSoundEnabled,
} from "@/lib/inbox-notification-sound";
import { Switch } from "@/components/ui/switch";
import type { QueueId } from "@/lib/queue-prefs";
import { NotificationQueueToggles } from "@/components/notification-queue-toggles";
import {
  CHAT_BUBBLE_PALETTE,
  CHAT_APPEARANCE_PALETTES,
  DEFAULT_CHAT_BACKGROUND_COLOR,
  DEFAULT_CHAT_BUBBLE_COLOR,
  DEFAULT_CHAT_BUBBLE_TEXT_COLOR,
  DEFAULT_CUSTOMER_BUBBLE_COLOR,
  DEFAULT_CUSTOMER_BUBBLE_TEXT_COLOR,
  chatBackgroundStyle,
  contrastRatio,
  contrastingTextColor,
  normalizeHexColor,
} from "@/lib/chat-appearance";
import { requiredFieldClassName, showRequiredFieldsToast } from "@/lib/required-fields";

import { EmpresaSettings } from "@/routes/configuracoes.empresa";
import { FinanceiroSettings } from "@/components/company-financial-settings";

export const Route = createFileRoute("/perfil")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { aba?: "empresa" | "financeiro" | "plano" } => ({
    aba:
      search.aba === "empresa" || search.aba === "financeiro" || search.aba === "plano"
        ? search.aba
        : undefined,
  }),
  component: PerfilPage,
});

function PerfilPage() {
  const user = useSession((state) => state.user);
  const [sidebarHoverEnabled, setSidebarHoverEnabled] = useSidebarHoverPreference(user?.id);
  const { aba } = Route.useSearch();
  const impersonating = useSession((state) => state.impersonating);
  const master = useQuery({
    queryKey: ["trixus", "administrator-assignment", user?.empresaId, user?.id],
    queryFn: organizationApi.userCapabilities,
    enabled: !!user?.empresaId && user?.roleKey === "tenant_admin" && !impersonating,
    staleTime: 0,
  });
  const canViewCompany =
    !impersonating && master.data?.capabilities.canAssignAdministratorProfile === true;
  const [tab, setTab] = React.useState<
    "appearance" | "preferences" | "empresa" | "financeiro" | "plano"
  >(canViewCompany && aba ? aba : "preferences");
  React.useEffect(() => {
    if (aba && canViewCompany) setTab(aba);
    else if (!canViewCompany)
      setTab((current) =>
        current === "empresa" || current === "financeiro" || current === "plano"
          ? "preferences"
          : current,
      );
  }, [aba, canViewCompany]);
  const [automaticAudio, setAutomaticAudio] = React.useState(() =>
    automaticAudioTranscriptionEnabled(useSession.getState().user?.id),
  );
  const [soundEnabled, setSoundEnabled] = React.useState(() =>
    inboxNotificationSoundEnabled(useSession.getState().user?.id),
  );
  const [tagSoundEnabled, setTagSoundEnabled] = React.useState(() =>
    inboxTagNotificationSoundEnabled(useSession.getState().user?.id),
  );
  const [savingAvatar, setSavingAvatar] = React.useState(false);
  const [savingPreferences, setSavingPreferences] = React.useState(false);
  const [sidebarCollapsedDraft, setSidebarCollapsedDraft] = React.useState(
    user?.keepSidebarCollapsed ?? false,
  );
  const [sidebarHoverDraft, setSidebarHoverDraft] = React.useState(sidebarHoverEnabled);
  const favoritePreferencesRef = React.useRef<ChatDepartmentPreferencesHandle>(null);
  const [favoriteState, setFavoriteState] = React.useState({ dirty: false, ready: false });
  const favoritesShown =
    !impersonating && user?.permissions?.some((permission) => permission.startsWith("chat."));
  React.useEffect(() => {
    setSidebarCollapsedDraft(user?.keepSidebarCollapsed ?? false);
  }, [user?.id, user?.keepSidebarCollapsed]);
  React.useEffect(() => {
    setSidebarHoverDraft(sidebarHoverEnabled);
  }, [user?.id, sidebarHoverEnabled]);
  const [notificationQueues, setNotificationQueues] = React.useState(() =>
    inboxNotificationQueues(useSession.getState().user?.id),
  );
  const [savedNotifications, setSavedNotifications] = React.useState(() => ({
    automaticAudio: automaticAudioTranscriptionEnabled(useSession.getState().user?.id),
    sound: inboxNotificationSoundEnabled(useSession.getState().user?.id),
    tags: inboxTagNotificationSoundEnabled(useSession.getState().user?.id),
    queues: inboxNotificationQueues(useSession.getState().user?.id),
  }));
  const notificationsDirty =
    automaticAudio !== savedNotifications.automaticAudio ||
    soundEnabled !== savedNotifications.sound ||
    tagSoundEnabled !== savedNotifications.tags ||
    NOTIFICATION_QUEUES.some(
      ({ id }) => notificationQueues.includes(id) !== savedNotifications.queues.includes(id),
    );
  React.useEffect(() => {
    const saved = {
      automaticAudio: automaticAudioTranscriptionEnabled(user?.id),
      sound: inboxNotificationSoundEnabled(user?.id),
      tags: inboxTagNotificationSoundEnabled(user?.id),
      queues: inboxNotificationQueues(user?.id),
    };
    setAutomaticAudio(saved.automaticAudio);
    setSoundEnabled(saved.sound);
    setTagSoundEnabled(saved.tags);
    setNotificationQueues(saved.queues);
    setSavedNotifications(saved);
  }, [user?.id]);
  const [photoMenuOpen, setPhotoMenuOpen] = React.useState(false);
  const [cameraOpen, setCameraOpen] = React.useState(false);
  const [photoPreviewOpen, setPhotoPreviewOpen] = React.useState(false);
  const [savingPassword, setSavingPassword] = React.useState(false);
  const [passwordModalOpen, setPasswordModalOpen] = React.useState(false);
  const [savingAppearance, setSavingAppearance] = React.useState(false);
  const [requiredPasswordErrors, setRequiredPasswordErrors] = React.useState({
    currentPassword: false,
    newPassword: false,
    confirmPassword: false,
  });
  const [chatBubbleColor, setChatBubbleColor] = React.useState(
    () => useSession.getState().user?.chatBubbleColor ?? DEFAULT_CHAT_BUBBLE_COLOR,
  );
  const [chatBubbleTextColor, setChatBubbleTextColor] = React.useState(
    () => useSession.getState().user?.chatBubbleTextColor ?? DEFAULT_CHAT_BUBBLE_TEXT_COLOR,
  );
  const [customerBubbleColor, setCustomerBubbleColor] = React.useState(
    () => useSession.getState().user?.customerBubbleColor ?? DEFAULT_CUSTOMER_BUBBLE_COLOR,
  );
  const [customerBubbleTextColor, setCustomerBubbleTextColor] = React.useState(
    () => useSession.getState().user?.customerBubbleTextColor ?? DEFAULT_CUSTOMER_BUBBLE_TEXT_COLOR,
  );
  const [chatBackgroundColor, setChatBackgroundColor] = React.useState(
    () => useSession.getState().user?.chatBackgroundColor ?? DEFAULT_CHAT_BACKGROUND_COLOR,
  );
  const [chatBackgroundMode, setChatBackgroundMode] = React.useState<"image" | "color">(() =>
    useSession.getState().user?.chatBackgroundMode === "COLOR" ? "color" : "image",
  );
  const [confirmAppearanceReset, setConfirmAppearanceReset] = React.useState(false);
  const [currentPassword, setCurrentPassword] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [showNewPassword, setShowNewPassword] = React.useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const photoButtonRef = React.useRef<HTMLButtonElement>(null);
  const roleMeta = user ? ROLE_META[user.role] : null;
  const displayName = user?.nome ?? "Usuário";

  const canEditOwnName = user?.roleKey === "tenant_admin" && !impersonating;
  const [profileName, setProfileName] = React.useState(displayName);
  const [savingName, setSavingName] = React.useState(false);
  const [nameModalOpen, setNameModalOpen] = React.useState(false);
  React.useEffect(() => setProfileName(displayName), [displayName]);
  const saveName = async () => {
    if (!canEditOwnName || savingName || !profileName.trim()) return;
    const updateSession = capturePresentedSessionUpdater();
    setSavingName(true);
    try {
      const updated = await organizationApi.updateMyProfile({ name: profileName.trim() });
      updateSession((state) => ({
        user: state.user ? { ...state.user, nome: updated.user.name } : state.user,
      }));
      setNameModalOpen(false);
    } catch (error) {
      toast.error((error as Error).message || "Não foi possível atualizar o nome.");
    } finally {
      setSavingName(false);
    }
  };
  const initialsScope = user?.empresaNome ?? roleMeta?.scope ?? "Trixus";
  const newPasswordMatchesCurrent =
    Boolean(currentPassword) && Boolean(newPassword) && currentPassword === newPassword;
  const confirmPasswordMatchesCurrent =
    Boolean(currentPassword) && Boolean(confirmPassword) && currentPassword === confirmPassword;
  const passwordsDoNotMatch =
    Boolean(newPassword) && Boolean(confirmPassword) && newPassword !== confirmPassword;
  const passwordReuseError = "A nova senha deve ser diferente da senha atual.";
  const passwordConfirmationError = "A confirmação da senha não confere.";

  React.useEffect(() => {
    setChatBubbleColor(user?.chatBubbleColor ?? DEFAULT_CHAT_BUBBLE_COLOR);
    setChatBubbleTextColor(user?.chatBubbleTextColor ?? DEFAULT_CHAT_BUBBLE_TEXT_COLOR);
    setCustomerBubbleColor(user?.customerBubbleColor ?? DEFAULT_CUSTOMER_BUBBLE_COLOR);
    setCustomerBubbleTextColor(user?.customerBubbleTextColor ?? DEFAULT_CUSTOMER_BUBBLE_TEXT_COLOR);
    setChatBackgroundColor(user?.chatBackgroundColor ?? DEFAULT_CHAT_BACKGROUND_COLOR);
    setChatBackgroundMode(user?.chatBackgroundMode === "COLOR" ? "color" : "image");
  }, [
    user?.chatBackgroundColor,
    user?.chatBackgroundMode,
    user?.chatBubbleColor,
    user?.chatBubbleTextColor,
    user?.customerBubbleColor,
    user?.customerBubbleTextColor,
    user?.id,
  ]);

  const saveAppearance = async (reset = false) => {
    const updateSession = capturePresentedSessionUpdater();
    if (!user || savingAppearance) return;
    const background = reset
      ? DEFAULT_CHAT_BUBBLE_COLOR
      : normalizeHexColor(chatBubbleColor, DEFAULT_CHAT_BUBBLE_COLOR);
    const textColor = reset
      ? DEFAULT_CHAT_BUBBLE_TEXT_COLOR
      : normalizeHexColor(chatBubbleTextColor, contrastingTextColor(background));
    const customerBackground = reset
      ? DEFAULT_CUSTOMER_BUBBLE_COLOR
      : normalizeHexColor(customerBubbleColor, DEFAULT_CUSTOMER_BUBBLE_COLOR);
    const customerText = reset
      ? DEFAULT_CUSTOMER_BUBBLE_TEXT_COLOR
      : normalizeHexColor(customerBubbleTextColor, contrastingTextColor(customerBackground));
    const useBackgroundImage = reset || chatBackgroundMode === "image";
    const conversationBackground = useBackgroundImage
      ? null
      : normalizeHexColor(chatBackgroundColor, DEFAULT_CHAT_BACKGROUND_COLOR);
    setSavingAppearance(true);
    try {
      const updated = await organizationApi.updateMyProfile({
        chatBubbleColor: reset ? null : background,
        chatBubbleTextColor: reset ? null : textColor,
        customerBubbleColor: reset ? null : customerBackground,
        customerBubbleTextColor: reset ? null : customerText,
        chatBackgroundColor: conversationBackground,
        chatBackgroundMode: useBackgroundImage ? "IMAGE" : "COLOR",
      });
      setChatBubbleColor(updated.user.chatBubbleColor ?? DEFAULT_CHAT_BUBBLE_COLOR);
      setChatBubbleTextColor(updated.user.chatBubbleTextColor ?? DEFAULT_CHAT_BUBBLE_TEXT_COLOR);
      setCustomerBubbleColor(updated.user.customerBubbleColor ?? DEFAULT_CUSTOMER_BUBBLE_COLOR);
      setCustomerBubbleTextColor(
        updated.user.customerBubbleTextColor ?? DEFAULT_CUSTOMER_BUBBLE_TEXT_COLOR,
      );
      setChatBackgroundColor(updated.user.chatBackgroundColor ?? DEFAULT_CHAT_BACKGROUND_COLOR);
      setChatBackgroundMode(updated.user.chatBackgroundMode === "COLOR" ? "color" : "image");
      updateSession((state) => ({
        user: state.user
          ? {
              ...state.user,
              chatBubbleColor: updated.user.chatBubbleColor ?? undefined,
              chatBubbleTextColor: updated.user.chatBubbleTextColor ?? undefined,
              customerBubbleColor: updated.user.customerBubbleColor ?? undefined,
              customerBubbleTextColor: updated.user.customerBubbleTextColor ?? undefined,
              chatBackgroundColor: updated.user.chatBackgroundColor ?? undefined,
              chatBackgroundMode: updated.user.chatBackgroundMode ?? "IMAGE",
            }
          : state.user,
      }));
      toast.success(reset ? settingsRestoredMessage("Aparência") : "Aparência do Chat atualizada.");
    } catch (error) {
      toast.error((error as Error).message || "Não foi possível salvar a aparência do Chat.");
    } finally {
      setSavingAppearance(false);
    }
  };

  const changeNotificationQueues = (queues: QueueId[]) => {
    if (!user) return;
    setSoundEnabled(queues.length > 0);
    setNotificationQueues(queues);
  };

  const changeSoundPreference = (enabled: boolean) => {
    if (!user) return;
    const queues = enabled ? NOTIFICATION_QUEUES.map(({ id }) => id) : [];
    setSoundEnabled(enabled);
    setTagSoundEnabled(enabled);
    setNotificationQueues(queues);
  };

  const changeTagSoundPreference = (enabled: boolean) => {
    if (!user) return;
    setTagSoundEnabled(enabled);
  };

  const preferencesDirty =
    notificationsDirty ||
    favoriteState.dirty ||
    sidebarCollapsedDraft !== (user?.keepSidebarCollapsed ?? false) ||
    sidebarHoverDraft !== sidebarHoverEnabled;
  const cancelPreferences = () => {
    setAutomaticAudio(savedNotifications.automaticAudio);
    setSoundEnabled(savedNotifications.sound);
    setTagSoundEnabled(savedNotifications.tags);
    setNotificationQueues([...savedNotifications.queues]);
    setSidebarCollapsedDraft(user?.keepSidebarCollapsed ?? false);
    setSidebarHoverDraft(sidebarHoverEnabled);
    favoritePreferencesRef.current?.cancel();
  };
  const savePreferences = async () => {
    if (!user || !preferencesDirty || savingPreferences) return;
    const updateSession = capturePresentedSessionUpdater();
    const assertCurrent = captureUnifiedSessionRequestGuard();
    setSavingPreferences(true);
    try {
      if (favoritesShown) {
        if (!favoritePreferencesRef.current)
          throw new Error("Aguarde o carregamento dos departamentos favoritos.");
        await favoritePreferencesRef.current.save();
      }
      assertCurrent();
      if (sidebarCollapsedDraft !== (user.keepSidebarCollapsed ?? false)) {
        const updated = await organizationApi.updateMyProfile({
          keepSidebarCollapsed: sidebarCollapsedDraft,
        });
        assertCurrent();
        updateSession((state) => ({
          user: state.user
            ? {
                ...state.user,
                keepSidebarCollapsed: updated.user.keepSidebarCollapsed ?? sidebarCollapsedDraft,
              }
            : state.user,
        }));
      }
      if (sidebarHoverDraft !== sidebarHoverEnabled) setSidebarHoverEnabled(sidebarHoverDraft);
      if (notificationsDirty) {
        setAutomaticAudioTranscription(user.id, automaticAudio);
        setInboxNotificationQueues(user.id, notificationQueues);
        setInboxNotificationSoundEnabled(user.id, soundEnabled);
        setInboxTagNotificationSoundEnabled(user.id, tagSoundEnabled);
        setSavedNotifications({
          automaticAudio,
          sound: soundEnabled,
          tags: tagSoundEnabled,
          queues: [...notificationQueues],
        });
      }
      toast.success("Preferências salvas.");
    } catch (error) {
      toast.error(
        (error as Error).message ||
          "Não foi possível concluir o salvamento das preferências. As alterações pendentes foram mantidas.",
      );
    } finally {
      setSavingPreferences(false);
    }
  };

  const saveAvatarUrl = async (avatarUrl: string | null) => {
    const updateSession = capturePresentedSessionUpdater();
    if (!user) return;
    setSavingAvatar(true);
    try {
      const updated = await organizationApi.updateMyProfile({ avatarUrl });
      updateSession((state) => ({
        user: state.user
          ? {
              ...state.user,
              nome: updated.user.name,
              avatarUrl: updated.user.avatarUrl ?? undefined,
            }
          : state.user,
      }));
      toast.success(avatarUrl ? "Foto de perfil atualizada." : "Foto de perfil removida.");
    } catch (error) {
      toast.error((error as Error).message || "Não foi possível salvar a foto.");
      throw error;
    } finally {
      setSavingAvatar(false);
    }
  };

  const photoCrop = usePhotoCropper(saveAvatarUrl);
  const saveAvatar = (file: File | undefined) => {
    photoCrop.choose(file);
    if (inputRef.current) inputRef.current.value = "";
  };

  const closePasswordModal = () => {
    if (savingPassword) return;
    setPasswordModalOpen(false);
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setShowNewPassword(false);
    setShowConfirmPassword(false);
    setRequiredPasswordErrors({
      currentPassword: false,
      newPassword: false,
      confirmPassword: false,
    });
  };

  const savePassword = async () => {
    const nextRequiredErrors = {
      currentPassword: !currentPassword,
      newPassword: !newPassword,
      confirmPassword: !confirmPassword,
    };
    if (
      nextRequiredErrors.currentPassword ||
      nextRequiredErrors.newPassword ||
      nextRequiredErrors.confirmPassword
    ) {
      setRequiredPasswordErrors(nextRequiredErrors);
      showRequiredFieldsToast([
        ...(nextRequiredErrors.currentPassword ? ["Senha atual"] : []),
        ...(nextRequiredErrors.newPassword ? ["Nova senha"] : []),
        ...(nextRequiredErrors.confirmPassword ? ["Confirmar senha"] : []),
      ]);
      return;
    }
    if (newPassword.length < 6) {
      toast.error("A nova senha deve ter ao menos 6 caracteres.");
      return;
    }
    if (newPasswordMatchesCurrent) {
      toast.error(passwordReuseError);
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error("A confirmação da senha não confere.");
      return;
    }
    setSavingPassword(true);
    try {
      await organizationApi.updateMyProfile({ currentPassword, newPassword });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setRequiredPasswordErrors({
        currentPassword: false,
        newPassword: false,
        confirmPassword: false,
      });
      setPasswordModalOpen(false);
      setShowNewPassword(false);
      setShowConfirmPassword(false);
      toast.success("Senha atualizada.");
    } catch (error) {
      toast.error((error as Error).message || "Não foi possível alterar a senha.");
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <AppShell>
      <PageContainer>
        <SectionHeader title="Meu Perfil" />

        <div className="grid min-w-0 grid-cols-1 items-stretch gap-3 lg:grid-cols-[320px_minmax(0,1fr)]">
          <Card className="flex min-w-0 max-w-full self-start flex-col items-center text-center">
            <div className="relative">
              <button
                ref={photoButtonRef}
                type="button"
                disabled={savingAvatar}
                onClick={() => setPhotoMenuOpen((current) => !current)}
                className="group relative flex h-24 w-24 items-center justify-center overflow-hidden rounded-full border border-border bg-surface-1 text-center text-sm font-semibold text-muted-foreground disabled:opacity-60"
                title="Opções da foto"
                aria-label="Opções da foto"
              >
                <Avatar name={displayName} src={user?.avatarUrl} size={96} />
                <span className="absolute inset-0 flex items-center justify-center bg-black/35 text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                  <Camera className="h-8 w-8" />
                </span>
              </button>
              <ProfilePhotoMenu
                open={photoMenuOpen}
                anchorRef={photoButtonRef}
                fileInputRef={inputRef}
                onClose={() => setPhotoMenuOpen(false)}
              >
                <ProfilePhotoMenuButton
                  icon={<Eye className="h-4 w-4" />}
                  onClick={() => {
                    setPhotoMenuOpen(false);
                    if (!user?.avatarUrl)
                      return toast.info("Nenhuma foto cadastrada para este perfil.");
                    setPhotoPreviewOpen(true);
                  }}
                >
                  Mostrar foto
                </ProfilePhotoMenuButton>
                <ProfilePhotoMenuButton
                  icon={<Camera className="h-4 w-4" />}
                  onClick={() => {
                    setPhotoMenuOpen(false);
                    setCameraOpen(true);
                  }}
                >
                  Tirar foto
                </ProfilePhotoMenuButton>
                <ProfilePhotoMenuButton
                  icon={<Upload className="h-4 w-4" />}
                  onClick={() => {
                    setPhotoMenuOpen(false);
                    inputRef.current?.click();
                  }}
                >
                  Carregar foto
                </ProfilePhotoMenuButton>
                <div className="my-1 border-t border-border" />
                <ProfilePhotoMenuButton
                  className="trash-action"
                  icon={<Trash2 className="h-3.5 w-3.5" />}
                  onClick={() => {
                    setPhotoMenuOpen(false);
                    void saveAvatarUrl(null).catch(() => {});
                  }}
                >
                  Remover foto
                </ProfilePhotoMenuButton>
              </ProfilePhotoMenu>
              <input
                ref={inputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(event) => saveAvatar(event.target.files?.[0])}
              />
            </div>
            <div className="mt-3 flex justify-center">
              <Badge tone="success">Online</Badge>
            </div>
            <section
              className="mt-5 w-full border-t border-border pt-4 text-left"
              aria-label="Meu Perfil"
            >
              <dl className="space-y-2 text-xs">
                <div className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">Empresa</dt>
                  <dd className="min-w-0 break-words text-right font-medium">
                    {user?.empresaNome ?? "-"}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-muted-foreground">Nome</dt>
                  <dd className="flex min-w-0 items-center justify-end gap-1 text-right font-medium">
                    <span className="min-w-0 break-words">{displayName}</span>
                    {canEditOwnName && (
                      <button
                        type="button"
                        title="Alterar nome"
                        aria-label="Alterar nome"
                        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted-foreground transition hover:bg-surface-2 hover:text-primary focus-visible:outline focus-visible:outline-1 focus-visible:outline-primary"
                        onClick={() => {
                          setProfileName(displayName);
                          setNameModalOpen(true);
                        }}
                      >
                        <Pencil aria-hidden="true" className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">Perfil</dt>
                  <dd className="min-w-0 break-words text-right font-medium">
                    {roleMeta?.label ?? "Usuário"}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">E-mail</dt>
                  <dd className="min-w-0 break-all text-right">{user?.email ?? "-"}</dd>
                </div>
              </dl>
              <div className="mt-3 flex justify-end gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  className="hover:bg-gradient-brand hover:!text-white hover:!border-transparent hover:brightness-110"
                  onClick={() => setPasswordModalOpen(true)}
                >
                  Alterar senha
                </Button>
              </div>
              {canEditOwnName && (
                <div
                  data-profile-info-alert
                  className="mt-5 flex items-center gap-3 text-left rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-blue-700 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-200"
                >
                  <Info aria-hidden="true" className="!h-[25px] !w-[25px] shrink-0" />
                  <div className="min-w-0">
                    <p className="font-semibold">
                      Este usuário possui acesso a todas as funcionalidades do plano contratado.
                    </p>
                  </div>
                </div>
              )}
              <p className="mt-3 border-t border-border pt-3 text-center text-[11px] font-semibold tracking-[0.16em] text-muted-foreground">
                V 1.0
              </p>
            </section>
          </Card>

          <Card className="h-full min-w-0 max-w-full" data-profile-preferences-panel>
            <div className="mb-3 flex w-full min-w-0 max-w-full overflow-x-auto border-b border-border text-sm">
              <ProfileTabButton
                active={tab === "preferences"}
                onClick={() => setTab("preferences")}
              >
                <SlidersHorizontal className="h-4 w-4" /> Preferências
              </ProfileTabButton>
              <ProfileTabButton active={tab === "appearance"} onClick={() => setTab("appearance")}>
                <Palette className="h-4 w-4" /> Aparência
              </ProfileTabButton>
              {canViewCompany && (
                <>
                  <ProfileTabButton
                    active={tab === "financeiro"}
                    onClick={() => setTab("financeiro")}
                  >
                    <CreditCard className="h-4 w-4" /> Faturas
                  </ProfileTabButton>
                  <ProfileTabButton active={tab === "plano"} onClick={() => setTab("plano")}>
                    <CreditCard className="h-4 w-4" /> Meu Plano
                  </ProfileTabButton>
                  <ProfileTabButton active={tab === "empresa"} onClick={() => setTab("empresa")}>
                    <Building2 className="h-4 w-4" /> Empresa
                  </ProfileTabButton>
                </>
              )}
            </div>
            {tab === "preferences" ? (
              <section aria-label="Preferências" className="w-full min-w-0">
                <fieldset disabled={savingPreferences} className="min-w-0">
                  {!impersonating &&
                    user?.permissions?.some((permission) => permission.startsWith("chat.")) && (
                      <ChatDepartmentPreferences
                        ref={favoritePreferencesRef}
                        onStateChange={setFavoriteState}
                      />
                    )}
                  <h3 className="mt-3 border-t border-border pt-3 text-base font-semibold">
                    Menu Recolhido
                  </h3>
                  <div className="profile-sidebar-options-grid">
                    <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface-1 p-3">
                      <div>
                        <label
                          htmlFor="profile-keep-sidebar-collapsed"
                          className="text-sm font-medium"
                        >
                          Manter menu recolhido
                        </label>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Mantém o menu lateral recolhido por padrão. Pressione F7 para
                          ativar/desativar.
                        </p>
                      </div>
                      <Switch
                        id="profile-keep-sidebar-collapsed"
                        checked={sidebarCollapsedDraft}
                        disabled={savingPreferences}
                        onCheckedChange={setSidebarCollapsedDraft}
                        aria-label="Manter menu recolhido"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface-1 p-3">
                      <label htmlFor="profile-sidebar-hover" className="text-sm font-medium">
                        Abrir menu ao passar o mouse
                      </label>
                      <Switch
                        id="profile-sidebar-hover"
                        aria-label="Abrir menu ao passar o mouse"
                        checked={sidebarHoverDraft}
                        disabled={!sidebarCollapsedDraft}
                        onCheckedChange={setSidebarHoverDraft}
                      />
                    </div>
                  </div>
                  <h3 className="mt-3 border-t border-border pt-3 text-base font-semibold">
                    Notificações
                  </h3>
                  <div className="mt-3 w-full min-w-0 rounded-xl border border-border p-3">
                    <div className="flex items-center justify-between gap-3 pr-3">
                      <div className="flex min-w-0 items-start gap-3">
                        <span className="mt-0.5 rounded-lg bg-primary/10 p-2 text-primary">
                          {soundEnabled ? (
                            <Volume2 className="h-4 w-4" />
                          ) : (
                            <VolumeX className="h-4 w-4" />
                          )}
                        </span>
                        <div className="min-w-0 break-words">
                          <h3 className="text-sm font-medium">Aviso sonoro de novas mensagens</h3>
                          <p className="mt-1 hidden text-xs text-muted-foreground sm:block">
                            Reproduz um som quando uma nova mensagem é recebida no atendimento.
                          </p>
                        </div>
                      </div>
                      <label
                        htmlFor="profile-notification-sound"
                        className="flex shrink-0 items-center gap-2 text-sm"
                      >
                        Todos
                        <Switch
                          id="profile-notification-sound"
                          checked={
                            soundEnabled &&
                            tagSoundEnabled &&
                            NOTIFICATION_QUEUES.every(({ id }) => notificationQueues.includes(id))
                          }
                          onCheckedChange={changeSoundPreference}
                          aria-label="Todos - Aviso sonoro de novas mensagens"
                        />
                      </label>
                    </div>
                    <fieldset className="mt-3 border-t border-border pt-4">
                      <legend className="text-sm font-medium">Receber avisos nas abas</legend>
                      <NotificationQueueToggles
                        enabled
                        selected={notificationQueues}
                        onChange={changeNotificationQueues}
                      />
                    </fieldset>
                    <div className="mt-3 flex w-full min-w-0 items-center justify-between gap-3 border-t border-border pt-3 pr-3">
                      <div className="flex min-w-0 items-start gap-3">
                        <span className="mt-0.5 rounded-lg bg-primary/10 p-2 text-primary">
                          {tagSoundEnabled ? (
                            <Volume2 className="h-4 w-4" />
                          ) : (
                            <VolumeX className="h-4 w-4" />
                          )}
                        </span>
                        <div className="min-w-0 break-words">
                          <label
                            htmlFor="profile-tag-notification-sound"
                            className="text-sm font-medium"
                          >
                            Aviso sonoro de etiquetas
                          </label>
                          <p className="mt-1 text-xs text-muted-foreground">
                            Avisa sobre uma nova conversa passiva com etiqueta sonora ativa.
                          </p>
                        </div>
                      </div>
                      <Switch
                        id="profile-tag-notification-sound"
                        checked={tagSoundEnabled}
                        onCheckedChange={changeTagSoundPreference}
                        aria-label="Aviso sonoro de etiquetas"
                      />
                    </div>
                  </div>
                  <section className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-border p-3">
                    <div>
                      <label htmlFor="profile-automatic-audio" className="text-sm font-medium">
                        Transcrever áudio automaticamente
                      </label>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Transcreve os áudios recebidos ao visualizá-los na conversa, mantendo o
                        áudio original.
                      </p>
                    </div>
                    <Switch
                      id="profile-automatic-audio"
                      aria-label="Transcrever áudio automaticamente"
                      checked={automaticAudio}
                      onCheckedChange={setAutomaticAudio}
                    />
                  </section>
                  <div className="mt-3 flex justify-end gap-2 border-t border-border pt-3">
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={cancelPreferences}
                      disabled={!preferencesDirty || savingPreferences}
                    >
                      Cancelar
                    </Button>
                    <Button
                      type="button"
                      onClick={() => void savePreferences()}
                      disabled={
                        !user ||
                        !preferencesDirty ||
                        savingPreferences ||
                        (favoritesShown && !favoriteState.ready)
                      }
                    >
                      {savingPreferences ? "Salvando..." : "Salvar alterações"}
                    </Button>
                  </div>
                </fieldset>
              </section>
            ) : tab === "empresa" ? (
              canViewCompany && <EmpresaSettings />
            ) : tab === "plano" ? (
              canViewCompany && <CompanyPlan />
            ) : tab === "financeiro" ? (
              canViewCompany && <FinanceiroSettings />
            ) : (
              <section aria-labelledby="chat-appearance-title">
                <ChatAppearancePanel
                  chatBubbleColor={chatBubbleColor}
                  chatBubbleTextColor={chatBubbleTextColor}
                  customerBubbleColor={customerBubbleColor}
                  customerBubbleTextColor={customerBubbleTextColor}
                  chatBackgroundColor={chatBackgroundColor}
                  chatBackgroundMode={chatBackgroundMode}
                  saving={savingAppearance}
                  onChatBubbleColorChange={setChatBubbleColor}
                  onChatBubbleTextColorChange={setChatBubbleTextColor}
                  onCustomerBubbleColorChange={setCustomerBubbleColor}
                  onCustomerBubbleTextColorChange={setCustomerBubbleTextColor}
                  onChatBackgroundColorChange={setChatBackgroundColor}
                  onChatBackgroundModeChange={setChatBackgroundMode}
                  onReset={() => setConfirmAppearanceReset(true)}
                  onSave={() => void saveAppearance()}
                />
                <ConfirmDialog
                  open={confirmAppearanceReset}
                  title="Restaurar aparência?"
                  description="As cores oficiais do Trixus serão restauradas para este usuário."
                  confirmLabel="Restaurar"
                  onClose={() => setConfirmAppearanceReset(false)}
                  onConfirm={async () => {
                    await saveAppearance(true);
                    setConfirmAppearanceReset(false);
                  }}
                />
              </section>
            )}
          </Card>
        </div>
        <Modal
          open={nameModalOpen && canEditOwnName}
          title="Alterar nome"
          size="sm"
          onClose={() => {
            if (!savingName) {
              setNameModalOpen(false);
              setProfileName(displayName);
            }
          }}
          dismissible={!savingName}
          footer={
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                disabled={savingName}
                onClick={() => {
                  setNameModalOpen(false);
                  setProfileName(displayName);
                }}
              >
                Cancelar
              </Button>
              <Button
                type="button"
                disabled={savingName || !profileName.trim() || profileName.trim() === displayName}
                onClick={() => void saveName()}
              >
                {savingName ? "Salvando..." : "Salvar alterações"}
              </Button>
            </div>
          }
        >
          <Field label="Nome">
            <Input
              value={profileName}
              maxLength={120}
              onChange={(event) => setProfileName(event.target.value)}
            />
          </Field>
        </Modal>
        <Modal
          open={passwordModalOpen}
          onClose={closePasswordModal}
          title="Alterar senha"
          size="sm"
          dismissible={!savingPassword}
          initialFocus='input[autocomplete="current-password"]'
          footer={
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={closePasswordModal}
                disabled={savingPassword}
              >
                Cancelar
              </Button>
              <Button type="button" onClick={() => void savePassword()} disabled={savingPassword}>
                {savingPassword ? "Salvando..." : "Salvar alterações"}
              </Button>
            </div>
          }
        >
          <div className="grid grid-cols-1 gap-3">
            <div className="col-span-1">
              <Field label="Senha atual *">
                <Input
                  type="password"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(event) => {
                    setCurrentPassword(event.target.value);
                    if (event.target.value)
                      setRequiredPasswordErrors((current) => ({
                        ...current,
                        currentPassword: false,
                      }));
                  }}
                  aria-invalid={requiredPasswordErrors.currentPassword}
                  className={requiredFieldClassName(requiredPasswordErrors.currentPassword)}
                />
              </Field>
            </div>
            <Field label="Nova senha *">
              <PasswordInput
                value={newPassword}
                visible={showNewPassword}
                autoComplete="new-password"
                onChange={(value) => {
                  setNewPassword(value);
                  if (value)
                    setRequiredPasswordErrors((current) => ({
                      ...current,
                      newPassword: false,
                    }));
                }}
                onToggle={() => setShowNewPassword((value) => !value)}
                error={newPasswordMatchesCurrent ? passwordReuseError : undefined}
                invalid={requiredPasswordErrors.newPassword}
                errorId="profile-new-password-reuse-error"
              />
            </Field>
            <Field label="Confirmar senha *">
              <PasswordInput
                value={confirmPassword}
                visible={showConfirmPassword}
                autoComplete="new-password"
                onChange={(value) => {
                  setConfirmPassword(value);
                  if (value)
                    setRequiredPasswordErrors((current) => ({
                      ...current,
                      confirmPassword: false,
                    }));
                }}
                onToggle={() => setShowConfirmPassword((value) => !value)}
                error={
                  passwordsDoNotMatch
                    ? passwordConfirmationError
                    : confirmPasswordMatchesCurrent
                      ? passwordReuseError
                      : undefined
                }
                errorId="profile-confirm-password-reuse-error"
                invalid={requiredPasswordErrors.confirmPassword}
              />
            </Field>
          </div>
        </Modal>
        {photoCrop.dialog}
        <ProfileCameraModal
          open={cameraOpen}
          onClose={() => setCameraOpen(false)}
          onCapture={(avatarUrl) => {
            setCameraOpen(false);
            photoCrop.choose(avatarUrl);
          }}
        />
        <ProfilePhotoPreviewModal
          open={photoPreviewOpen}
          src={user?.avatarUrl}
          onClose={() => setPhotoPreviewOpen(false)}
        />
      </PageContainer>
    </AppShell>
  );
}

type ChatBackgroundMode = "image" | "color";

function ChatAppearancePanel({
  chatBubbleColor,
  chatBubbleTextColor,
  customerBubbleColor,
  customerBubbleTextColor,
  chatBackgroundColor,
  chatBackgroundMode,
  saving,
  onChatBubbleColorChange,
  onChatBubbleTextColorChange,
  onCustomerBubbleColorChange,
  onCustomerBubbleTextColorChange,
  onChatBackgroundColorChange,
  onChatBackgroundModeChange,
  onReset,
  onSave,
}: {
  chatBubbleColor: string;
  chatBubbleTextColor: string;
  customerBubbleColor: string;
  customerBubbleTextColor: string;
  chatBackgroundColor: string;
  chatBackgroundMode: ChatBackgroundMode;
  saving: boolean;
  onChatBubbleColorChange: (value: string) => void;
  onChatBubbleTextColorChange: (value: string) => void;
  onCustomerBubbleColorChange: (value: string) => void;
  onCustomerBubbleTextColorChange: (value: string) => void;
  onChatBackgroundColorChange: (value: string) => void;
  onChatBackgroundModeChange: (value: ChatBackgroundMode) => void;
  onReset: () => void;
  onSave: () => void;
}) {
  const currentColors = [
    normalizeHexColor(chatBubbleColor, DEFAULT_CHAT_BUBBLE_COLOR),
    normalizeHexColor(chatBubbleTextColor, DEFAULT_CHAT_BUBBLE_TEXT_COLOR),
    normalizeHexColor(customerBubbleColor, DEFAULT_CUSTOMER_BUBBLE_COLOR),
    normalizeHexColor(customerBubbleTextColor, DEFAULT_CUSTOMER_BUBBLE_TEXT_COLOR),
    normalizeHexColor(chatBackgroundColor, DEFAULT_CHAT_BACKGROUND_COLOR),
  ];
  const selectedPalette = Object.entries(CHAT_APPEARANCE_PALETTES).find(([name, colors]) => {
    const paletteMatches = colors.every((color, index) => color === currentColors[index]);
    return paletteMatches && (name !== "Padrão" || chatBackgroundMode === "image");
  })?.[0];
  const colorsValid = [
    chatBubbleColor,
    chatBubbleTextColor,
    customerBubbleColor,
    customerBubbleTextColor,
    ...(chatBackgroundMode === "color" ? [chatBackgroundColor] : []),
  ].every((color) => /^#[0-9A-Fa-f]{6}$/.test(color));
  const hasLowContrast =
    contrastRatio(chatBubbleColor, chatBubbleTextColor) < 4.5 ||
    contrastRatio(customerBubbleColor, customerBubbleTextColor) < 4.5;

  const applyPalette = (name: string, colors: readonly string[]) => {
    onChatBubbleColorChange(colors[0]);
    onChatBubbleTextColorChange(colors[1]);
    onCustomerBubbleColorChange(colors[2]);
    onCustomerBubbleTextColorChange(colors[3]);
    onChatBackgroundColorChange(colors[4]);
    onChatBackgroundModeChange(name === "Padrão" ? "image" : "color");
  };

  const appearanceActions = (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
      <Button variant="ghost" onClick={onReset} disabled={saving}>
        <RotateCcw className="mr-1.5 h-4 w-4" /> Restaurar padrão
      </Button>
      <Button
        variant="primary"
        className="save-action-button"
        onClick={onSave}
        disabled={saving || !colorsValid}
      >
        Salvar configuração
      </Button>
    </div>
  );

  return (
    <div data-profile-appearance>
      <p id="chat-appearance-title" className="text-base font-semibold">
        Personalize a aparência das conversas
      </p>
      <p className="mt-1 text-xs text-muted-foreground">
        Escolha as cores e o fundo que melhor se adequam à sua visualização. As alterações são
        aplicadas somente ao seu perfil.
      </p>

      <div className="profile-appearance-layout mt-3">
        <div className="min-w-0 space-y-3">
          <div className="rounded-xl border border-border p-3">
            <p className="text-sm font-semibold">Paletas de cores predefinidas</p>
            <div className="mt-3 grid grid-cols-3 gap-2 lg:grid-cols-6">
              {Object.entries(CHAT_APPEARANCE_PALETTES).map(([name, colors]) => (
                <button
                  key={name}
                  type="button"
                  aria-pressed={selectedPalette === name}
                  onClick={() => applyPalette(name, colors)}
                  className={`relative flex min-h-20 flex-col items-center justify-between rounded-lg border p-3 text-center transition hover:border-primary/60 ${
                    selectedPalette === name
                      ? "border-primary bg-primary/5 ring-1 ring-primary"
                      : "border-border bg-surface-1"
                  }`}
                >
                  <ChoiceIndicator selected={selectedPalette === name} />
                  <span className="mx-auto flex w-fit overflow-hidden rounded-md border border-border">
                    <span className="h-[24px] w-7" style={{ backgroundColor: colors[0] }} />
                    <span className="h-[24px] w-7" style={{ backgroundColor: colors[2] }} />
                  </span>
                  <span className="mt-1.5 block text-[11px] font-medium leading-tight">{name}</span>
                </button>
              ))}
              <button
                type="button"
                aria-pressed={!selectedPalette}
                onClick={() => onChatBackgroundModeChange("color")}
                className={`relative flex min-h-20 flex-col items-center justify-between rounded-lg border p-3 text-center transition hover:border-primary/60 ${
                  !selectedPalette
                    ? "border-primary bg-primary/5 ring-1 ring-primary"
                    : "border-border bg-surface-1"
                }`}
              >
                <ChoiceIndicator selected={!selectedPalette} />
                <span className="mx-auto flex h-[24px] w-14 items-center justify-center rounded-md border border-border bg-gradient-to-r from-blue-500 via-emerald-400 to-rose-500">
                  <Palette className="h-4 w-4 text-white" />
                </span>
                <span className="mt-1.5 block text-[11px] font-medium leading-tight">
                  Personalizada
                </span>
              </button>
            </div>
          </div>

          <div>
            <p className="mb-2 text-sm font-semibold">Cores das mensagens</p>
            <div className="profile-message-color-sections">
              <div className="rounded-xl border border-border p-4">
                <p className="text-sm font-semibold">Mensagens do cliente (lado esquerdo)</p>
                <p className="text-xs text-muted-foreground">Cor das mensagens recebidas.</p>
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <ColorField
                    label="Cor da mensagem"
                    value={customerBubbleColor}
                    onChange={onCustomerBubbleColorChange}
                  />
                  <ColorField
                    label="Cor do texto"
                    value={customerBubbleTextColor}
                    onChange={onCustomerBubbleTextColorChange}
                  />
                </div>
                <div
                  className="mt-3 flex flex-wrap gap-2"
                  aria-label="Cores rápidas das mensagens do cliente"
                >
                  {CHAT_BUBBLE_PALETTE.map((color) => (
                    <button
                      key={color}
                      type="button"
                      className="h-8 w-8 rounded-full border-2 border-white shadow ring-1 ring-border"
                      style={{ backgroundColor: color }}
                      aria-label={`Usar cor ${color} nas mensagens do cliente`}
                      onClick={() => onCustomerBubbleColorChange(color)}
                    />
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-border p-4">
                <p className="text-sm font-semibold">Minhas mensagens (lado direito)</p>
                <p className="text-xs text-muted-foreground">Cor das mensagens enviadas.</p>
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <ColorField
                    label="Cor da mensagem"
                    value={chatBubbleColor}
                    onChange={onChatBubbleColorChange}
                  />
                  <ColorField
                    label="Cor do texto"
                    value={chatBubbleTextColor}
                    onChange={onChatBubbleTextColorChange}
                  />
                </div>
                <div className="mt-3 flex flex-wrap gap-2" aria-label="Cores rápidas da mensagem">
                  {CHAT_BUBBLE_PALETTE.map((color) => (
                    <button
                      key={color}
                      type="button"
                      className="h-8 w-8 rounded-full border-2 border-white shadow ring-1 ring-border"
                      style={{ backgroundColor: color }}
                      aria-label={`Usar cor ${color}`}
                      onClick={() => onChatBubbleColorChange(color)}
                    />
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-border p-4 lg:order-3 col-span-full">
                <p className="text-sm font-semibold">Plano de fundo da conversa</p>
                <p className="text-xs text-muted-foreground">
                  Use a imagem oficial do Chat ou substitua por uma cor sólida.
                </p>
                <div className="mt-3 grid min-w-0 grid-cols-2 items-stretch gap-3">
                  <button
                    type="button"
                    aria-pressed={chatBackgroundMode === "image"}
                    onClick={() => onChatBackgroundModeChange("image")}
                    className={`relative overflow-hidden rounded-lg border p-2 text-left ${
                      chatBackgroundMode === "image"
                        ? "border-primary ring-1 ring-primary"
                        : "border-border"
                    }`}
                  >
                    <span
                      className="inbox-message-background flex h-14 items-center justify-center rounded-md border border-border bg-cover"
                      aria-hidden="true"
                    >
                      <ImageIcon className="h-5 w-5 text-primary" />
                    </span>
                    <span className="mt-1.5 block text-xs font-medium">Imagem padrão</span>
                    <ChoiceIndicator selected={chatBackgroundMode === "image"} />
                  </button>
                  <div
                    role="radio"
                    aria-checked={chatBackgroundMode === "color"}
                    tabIndex={0}
                    onClick={() => onChatBackgroundModeChange("color")}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        onChatBackgroundModeChange("color");
                      }
                    }}
                    className={`relative rounded-lg border p-3 text-left ${
                      chatBackgroundMode === "color"
                        ? "border-primary ring-1 ring-primary"
                        : "border-border"
                    }`}
                  >
                    <span className="mb-2 flex items-center gap-2 text-xs font-medium">
                      Cor sólida
                    </span>
                    <ChoiceIndicator selected={chatBackgroundMode === "color"} />
                    <ColorInput
                      label="Cor do plano de fundo"
                      value={chatBackgroundColor}
                      onChange={(value) => {
                        onChatBackgroundColorChange(value);
                        onChatBackgroundModeChange("color");
                      }}
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>

          {hasLowContrast && (
            <p
              role="alert"
              className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning"
            >
              O contraste escolhido pode dificultar a leitura. Recomendamos razão mínima de 4,5:1.
            </p>
          )}

          <div className="hidden sm:block">{appearanceActions}</div>
        </div>

        <ConversationAppearancePreview
          chatBubbleColor={chatBubbleColor}
          chatBubbleTextColor={chatBubbleTextColor}
          customerBubbleColor={customerBubbleColor}
          customerBubbleTextColor={customerBubbleTextColor}
          chatBackgroundColor={chatBackgroundColor}
          chatBackgroundMode={chatBackgroundMode}
        />
        <div className="sm:hidden">{appearanceActions}</div>
      </div>
    </div>
  );
}

function ConversationAppearancePreview({
  chatBubbleColor,
  chatBubbleTextColor,
  customerBubbleColor,
  customerBubbleTextColor,
  chatBackgroundColor,
  chatBackgroundMode,
}: {
  chatBubbleColor: string;
  chatBubbleTextColor: string;
  customerBubbleColor: string;
  customerBubbleTextColor: string;
  chatBackgroundColor: string;
  chatBackgroundMode: ChatBackgroundMode;
}) {
  const ownStyle = {
    backgroundColor: normalizeHexColor(chatBubbleColor, DEFAULT_CHAT_BUBBLE_COLOR),
    color: normalizeHexColor(chatBubbleTextColor, DEFAULT_CHAT_BUBBLE_TEXT_COLOR),
  };
  const customerStyle = {
    backgroundColor: normalizeHexColor(customerBubbleColor, DEFAULT_CUSTOMER_BUBBLE_COLOR),
    color: normalizeHexColor(customerBubbleTextColor, DEFAULT_CUSTOMER_BUBBLE_TEXT_COLOR),
  };
  return (
    <aside className="mx-auto flex w-full max-w-sm flex-col overflow-hidden rounded-xl border border-border bg-surface-1 xl:h-full xl:max-w-none">
      <div className="border-b border-border px-4 py-3">
        <p className="text-sm font-semibold">Preview da conversa</p>
        <p className="text-[11px] text-muted-foreground">
          Veja como ficará a aparência das mensagens.
        </p>
      </div>
      <div className="flex items-center gap-3 border-b border-border bg-background px-3 py-3">
        <Avatar name="Christiane Oliveira" size={36} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-semibold">Christiane O.</p>
          <p className="truncate text-[10px] text-muted-foreground">(21) 96478-0851 · SUPORTE</p>
        </div>
        <Search className="h-4 w-4 text-muted-foreground" />
        <MoreVertical className="h-4 w-4 text-muted-foreground" />
      </div>
      <div
        data-profile-chat-background={chatBackgroundMode}
        className="inbox-message-background min-h-[370px] flex-1 space-y-3 px-3 py-4"
        style={chatBackgroundStyle(
          chatBackgroundMode === "color" ? chatBackgroundColor : null,
          chatBackgroundMode === "color" ? "COLOR" : "IMAGE",
        )}
      >
        <div className="flex items-center gap-2 text-[9px] text-muted-foreground">
          <span className="h-px flex-1 bg-border" />
          <span className="rounded-full bg-primary/10 px-2 py-1 text-primary">21 OUT 2026</span>
          <span className="h-px flex-1 bg-border" />
        </div>
        <div className="flex justify-start">
          <div>
            <div
              className="max-w-[205px] rounded-xl rounded-bl-sm px-3 py-2 text-xs shadow-card"
              style={customerStyle}
            >
              Olá, bom dia! Gostaria de saber sobre o meu atendimento.
            </div>
            <span className="mt-0.5 block text-[9px] text-muted-foreground">10:34</span>
          </div>
        </div>
        <div className="flex justify-end">
          <div>
            <div
              className="max-w-[205px] rounded-xl rounded-br-sm px-3 py-2 text-xs shadow-card"
              style={ownStyle}
            >
              Olá Christiane! Tudo bem? Vou verificar as informações para você.
            </div>
            <span className="mt-0.5 block text-right text-[9px] text-muted-foreground">
              10:35 ✓✓
            </span>
          </div>
        </div>
        <div className="flex justify-start">
          <div>
            <div
              className="max-w-[205px] rounded-xl rounded-bl-sm px-3 py-2 text-xs shadow-card"
              style={customerStyle}
            >
              Perfeito, obrigado!
            </div>
            <span className="mt-0.5 block text-[9px] text-muted-foreground">10:36</span>
          </div>
        </div>
        <div className="flex justify-end">
          <div>
            <div
              className="max-w-[205px] rounded-xl rounded-br-sm px-3 py-2 text-xs shadow-card"
              style={ownStyle}
            >
              Qualquer outra dúvida estamos à disposição!
            </div>
            <span className="mt-0.5 block text-right text-[9px] text-muted-foreground">
              10:37 ✓✓
            </span>
          </div>
        </div>
      </div>
      <div className="flex items-center gap-2 border-t border-border bg-background p-2">
        <div className="flex h-8 flex-1 items-center rounded-full border border-border px-3 text-[10px] text-muted-foreground">
          Digite uma mensagem...
        </div>
        <Paperclip className="h-4 w-4 text-muted-foreground" />
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary text-primary-foreground">
          <Send className="h-4 w-4" />
        </span>
      </div>
    </aside>
  );
}

function ColorField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <Field label={label}>
      <ColorInput label={label} value={value} onChange={onChange} />
    </Field>
  );
}

function ProfileTabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-4 py-2.5 font-medium transition ${
        active
          ? "border-primary text-primary"
          : "border-transparent text-muted-foreground hover:text-foreground"
      }`}
    >
      {children}
    </button>
  );
}

function PasswordInput({
  value,
  visible,
  autoComplete,
  onChange,
  onToggle,
  error,
  errorId,
  invalid = false,
}: {
  value: string;
  visible: boolean;
  autoComplete: string;
  onChange: (value: string) => void;
  onToggle: () => void;
  error?: string;
  errorId?: string;
  invalid?: boolean;
}) {
  return (
    <div>
      <div className="relative">
        <Input
          type={visible ? "text" : "password"}
          autoComplete={autoComplete}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={invalid || Boolean(error)}
          aria-describedby={error ? errorId : undefined}
          className={`pr-10 ${requiredFieldClassName(invalid || Boolean(error))}`}
        />
        <button
          type="button"
          onClick={onToggle}
          className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition hover:bg-surface-2 hover:text-foreground"
          aria-label={visible ? "Ocultar senha" : "Mostrar senha"}
          title={visible ? "Ocultar senha" : "Mostrar senha"}
        >
          {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
      {error && (
        <span
          id={errorId}
          role="alert"
          className="mt-1 block text-[11px] font-medium text-destructive"
        >
          {error}
        </span>
      )}
    </div>
  );
}

function ProfilePhotoMenuButton({
  icon,
  onClick,
  children,
  className = "",
}: {
  icon: React.ReactNode;
  onClick: () => void;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      className={`flex w-full items-center gap-3 px-4 py-2 text-left text-foreground transition hover:bg-surface-1 ${className}`}
      onClick={onClick}
    >
      <span className="text-muted-foreground">{icon}</span>
      {children}
    </button>
  );
}

function ProfilePhotoMenu({
  open,
  anchorRef,
  fileInputRef,
  onClose,
  children,
}: {
  open: boolean;
  anchorRef: React.RefObject<HTMLElement | null>;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const menuRef = React.useRef<HTMLDivElement | null>(null);
  const [position, setPosition] = React.useState({ top: 0, left: 0 });

  React.useEffect(() => {
    if (!open) return;
    const updatePosition = () => {
      const rect = anchorRef.current?.getBoundingClientRect();
      if (!rect) return;
      setPosition({
        top: Math.min(window.innerHeight - 220, rect.bottom + 8),
        left: Math.max(12, Math.min(window.innerWidth - 204, rect.left)),
      });
    };
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [anchorRef, open]);

  useSelectorDismiss(open, [menuRef, anchorRef, fileInputRef], onClose);

  if (!open || typeof document === "undefined") return null;
  return createPortal(
    <div
      ref={menuRef}
      className="fixed z-[260] w-48 rounded-lg border border-border bg-card py-2 text-sm shadow-xl"
      style={{ top: position.top, left: position.left }}
    >
      {children}
    </div>,
    document.body,
  );
}

function ProfileCameraModal({
  open,
  onClose,
  onCapture,
}: {
  open: boolean;
  onClose: () => void;
  onCapture: (dataUrl: string) => void;
}) {
  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const streamRef = React.useRef<MediaStream | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    setError(null);
    const stopCamera = () => {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    };
    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: "user" }, audio: false })
      .then((stream) => {
        if (cancelled) return stream.getTracks().forEach((track) => track.stop());
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      })
      .catch(() => setError("Não foi possível acessar a câmera neste dispositivo."));
    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [open]);

  const capture = () => {
    const video = videoRef.current;
    if (!video?.videoWidth || !video.videoHeight)
      return setError("A câmera ainda não está pronta.");
    const ratio = Math.min(1, 2048 / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(video.videoWidth * ratio));
    canvas.height = Math.max(1, Math.round(video.videoHeight * ratio));
    const context = canvas.getContext("2d");
    if (!context) return setError("Não foi possível capturar a imagem.");
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    onCapture(canvas.toDataURL("image/jpeg", 0.82));
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Tirar foto"
      size="md"
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" size="sm" onClick={capture} disabled={!!error}>
            Capturar
          </Button>
        </>
      }
    >
      {error ? (
        <div className="rounded-lg border border-border bg-surface-1 p-6 text-center text-sm text-muted-foreground">
          {error}
        </div>
      ) : (
        <video
          ref={videoRef}
          playsInline
          muted
          className="aspect-video w-full rounded-lg border border-border bg-black object-cover"
        />
      )}
    </Modal>
  );
}

function ProfilePhotoPreviewModal({
  open,
  src,
  onClose,
}: {
  open: boolean;
  src?: string;
  onClose: () => void;
}) {
  return (
    <Modal open={open && !!src} onClose={onClose} title="Foto de perfil" size="md">
      <div className="flex justify-center">
        {src && (
          <img
            src={src}
            alt="Foto de perfil"
            className="max-h-[70vh] w-full max-w-sm rounded-xl border border-border object-contain"
          />
        )}
      </div>
    </Modal>
  );
}
