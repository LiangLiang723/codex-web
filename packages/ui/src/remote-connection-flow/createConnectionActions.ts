import type { RemoteConnectionOpenPreference } from "@/app-shell/types.js";
import {
  isSameSourceServerUpdateTarget,
  DEFAULT_REMOTE_ASSET_INSTALL_MODE,
  ZCODE_VERSION,
  type ConnectionProfile,
  type RemoteTarget,
} from "@zcode/shared";
import { getErrorMessage } from "@/lib/errorMessage.js";
import { buildRemoteTargetFromProfile } from "@/lib/remoteConnectionWizard.js";
import { getRemoteConnectionDirectoryFailureState } from "@/lib/remoteConnectionDialogState.js";
import { logger } from "@/logger.js";
import {
  formatRemoteConnectionError,
  formatRemoteWorkspaceActionError,
  getRemoteDevicePresentationInput,
  resolveRemoteConnectionPresentation,
} from "@/lib/remoteConnectionPresentation.js";
import {
  getSourceServerDowngradeConfirmation,
  getSourceServerReinstallConfirmation,
  resolveSourceServerReinstallAvailability,
} from "@/lib/sourceServerUpdateAction.js";
import { formatRemoteLinkRailTarget } from "@/remote-connection/RemoteLinkRail.js";
import { useRemoteWorkspaceSessionStore } from "@/store/remoteWorkspaceSessionStore.js";
import { loadConnectionProfileCredentials } from "@/root/reconnectRemoteWorkspaceHistoryEntry.js";
import type { ConnectionState } from "@/remote-connection-flow/useConnectionState.js";
import type { ConnectionLifecycle } from "@/remote-connection-flow/createConnectionLifecycle.js";
import type { ConnectionAttempt } from "@/remote-connection-flow/createConnectionAttempt.js";

/** 安装、更新、目录与配置选择都由用户事件触发，与当前表单一起更新。 */
export function createConnectionActions(
  state: ConnectionState,
  lifecycle: ConnectionLifecycle,
  attempt: ConnectionAttempt,
) {
  const {
    intl,
    confirmDialog,
    cancelPendingRemoteConnection,
    applyOpenState,
    loading,
    setLoading,
    minimizedRef,
    setCompletionRunning,
    setBlockedCompletion,
    setAliasCredentialsPending,
    activeRequestIdRef,
    entryEpochRef,
    cancelActiveTrace,
    setCancelled,
    setError,
    setErrorCode,
    setRawError,
    setDirectoryPath,
    setCurrentStep,
    ownsConnectedSessionRef,
    connectedSessionId,
    connectedSessionIdRef,
    setConnectedSessionId,
    pendingRemoteTarget,
    pendingInstallConfirmation,
    setPendingInstallConfirmation,
    upgradeProfileId,
    setUpgradeProfileId,
    downgradeProfileId,
    setDowngradeProfileId,
    setUpgradeLoading,
    ownedUpdateEpochRef,
    settleForceUpdate,
    recognizedDeviceName,
    setRecognizedDeviceName,
    setRecognizedSourceServerId,
    activeProfileName,
    setActiveProfileName,
    pendingCompletionIntentRef,
    setSelectingDirectory,
    selectingDirectoryRef,
    resetConnectionLogs,
    setWorkspaceStepPath,
    baseServices,
    sourceManagement,
    sourceManagementSnapshot,
    reinstallProfile,
    updateProfileId,
    updateCancelable,
    updateConnectingRequestId,
    updatePendingRemoteTarget,
    resolveWorkspaceStepPath,
    resetFeedback,
    resetDirectorySelectionState,
    handleCancelSession,
  } = state;
  const {
    completion,
    onCancelled,
    onSelectProject,
    onCancelSession,
    localWorkspacePath,
    preferredDirectoryPath,
  } = state.normalized;
  const {
    setKind,
    setHost,
    setPort,
    setUsername,
    setSshAuthMethod,
    setAssetInstallMode,
    setPassword,
    setPrivateKeyPath,
    setPrivateKeyPassphrase,
    setWslDistro,
    setWslUser,
    setDockerContainer,
    setManualDockerContainer,
    setServerUrl,
    setServerName,
    setServerToken,
  } = state.form;
  const { closeDialog, updateRequiredServer } = lifecycle;
  const { startRemoteConnection, resumeRequiredServerUpdate, handleConnect } = attempt;
  const handleConfirmInstall = () => {
    logger.lifecycle.info("[remote-connection] 用户确认安装", {
      hasTarget: Boolean(pendingInstallConfirmation),
      activeRequestId: activeRequestIdRef.current,
      loading,
    });
    if (!pendingInstallConfirmation) return;
    const target = pendingInstallConfirmation;
    const intent = pendingCompletionIntentRef.current;
    setPendingInstallConfirmation(null);
    void startRemoteConnection(target, true, intent.preferredDirectoryPath, intent.options);
  };

  const handleCancelInstall = () => {
    if (completion === "device-management" && onCancelled) {
      const background = minimizedRef.current;
      closeDialog();
      onCancelled(background);
      return;
    }
    // 安装确认可能已排入事件队列；取消先撤销归属，旧确认不能重新发起连接。
    entryEpochRef.current += 1;
    setPendingInstallConfirmation(null);
    resetFeedback();
    setCancelled(true);
  };

  // 向导持有的更新在本机阶段可取消（R3 §6.3），是否取消以 Host 返回为准；远端阶段 Host 不取消。
  // 必须在撤销 epoch 之前调用：归属按当前 epoch 判断，其他入口发起的更新不受向导取消影响。
  const cancelOwnedSourceUpdate = async (): Promise<boolean> => {
    if (!sourceManagement || !updateProfileId) return false;
    if (ownedUpdateEpochRef.current !== entryEpochRef.current) return false;
    try {
      return (await sourceManagement.cancelSourceUpdate(updateProfileId)).canceled;
    } catch (error) {
      logger.warn("[remote-connection] 取消远端服务更新失败", error);
      return false;
    }
  };

  const abandonConnection = () => {
    if (completion === "device-management" && onCancelled) {
      const background = minimizedRef.current;
      closeDialog();
      onCancelled(background);
      return;
    }
    settleForceUpdate(false);
    cancelActiveTrace();
    const requestId = activeRequestIdRef.current;
    entryEpochRef.current += 1;
    setBlockedCompletion(null);
    setCompletionRunning(false);
    const sessionId = connectedSessionIdRef.current;
    if (sessionId && ownsConnectedSessionRef.current) void handleCancelSession(sessionId);
    setConnectedSessionId(null);
    updateConnectingRequestId(null);
    setLoading(false);
    // 取消先撤销 epoch，旧更新的 finally 不再有权清理 busy；在 owner 的取消入口同步收口。
    setUpgradeLoading(false);
    setPendingInstallConfirmation(null);
    setAliasCredentialsPending(false);
    resetFeedback();
    setCancelled(true);
    if (requestId) void cancelPendingRemoteConnection(requestId);
  };

  const handleCancelConnection = () => {
    if (!updateCancelable) {
      abandonConnection();
      return;
    }
    // Host 进入远端阶段时同步去掉可取消标记，快照稍后才到。以 Host 的取消结果为准：未取消就保持
    // 更新中，更新完成后照常继续原意图，按钮随下一份快照禁用。
    const epoch = entryEpochRef.current;
    void cancelOwnedSourceUpdate().then((canceled) => {
      if (canceled && entryEpochRef.current === epoch) abandonConnection();
    });
  };

  const handleStartPendingRemoteConnection = (automaticServerUpdateAttempted = false) => {
    if (!pendingRemoteTarget) {
      void handleConnect();
      return;
    }

    if (
      pendingRemoteTarget.kind === "ssh" &&
      !pendingRemoteTarget.password &&
      !pendingRemoteTarget.privateKeyPath
    ) {
      resetFeedback();
      setAliasCredentialsPending(true);
      return;
    }
    const intent = pendingCompletionIntentRef.current;
    void startRemoteConnection(
      pendingRemoteTarget,
      false,
      intent.preferredDirectoryPath,
      intent.options,
      automaticServerUpdateAttempted,
    );
  };

  const handleUpgradeRequiredServer = async () => {
    if (!upgradeProfileId || !pendingRemoteTarget || pendingRemoteTarget.kind === "server") return;
    if (await updateRequiredServer(upgradeProfileId, pendingRemoteTarget)) {
      handleStartPendingRemoteConnection(true);
    }
  };

  const handleDowngradeServer = async () => {
    if (!downgradeProfileId || !pendingRemoteTarget || pendingRemoteTarget.kind === "server")
      return;
    const state = sourceManagementSnapshot?.states.find(
      (candidate) => candidate.profileId === downgradeProfileId,
    );
    if (!state) return;
    const epoch = entryEpochRef.current;
    const confirmed = await confirmDialog(
      getSourceServerDowngradeConfirmation(state, intl.formatMessage),
    );
    // 确认框打开期间用户可能已取消或改选目标，旧确认不能再发起降级。
    if (!confirmed || entryEpochRef.current !== epoch) return;
    if (await updateRequiredServer(downgradeProfileId, pendingRemoteTarget, true)) {
      handleStartPendingRemoteConnection(true);
    }
  };

  const reinstallServer = reinstallProfile?.sourceServerId
    ? sourceManagementSnapshot?.servers.find(
        (server) => server.sourceServerId === reinstallProfile.sourceServerId,
      )
    : undefined;
  // Bug 原因（CR-01）：这里曾固定 deviceBusy=false 且只看 visible。设备卡或另一窗口正在更新/重启同一设备时，
  // 过时的失败页仍可再发 updateSource；Host 允许更新并存，会真的再跑一次安装。
  // 设备是否忙改读 Host 管理快照，与设备卡同一投影（更新中、重启、其他入口连接中均为“连接中”）；
  // 按 RDRI-01，此时失败页不提供入口。入口只在失败面板渲染，状态仍按“连接失败”判断。
  const reinstallDeviceBusy =
    Boolean(reinstallProfile) &&
    resolveRemoteConnectionPresentation(
      reinstallProfile?.sourceServerId
        ? getRemoteDevicePresentationInput(
            sourceManagementSnapshot,
            reinstallProfile.sourceServerId,
          )
        : (sourceManagementSnapshot?.states.find(
            (state) => state.profileId === reinstallProfile?.profileId,
          ) ?? {}),
    ).status === "connecting";
  const reinstallAvailability = resolveSourceServerReinstallAvailability({
    status: "failed",
    deviceBusy: reinstallDeviceBusy,
    installState: reinstallServer?.installState,
    lastSeenVersion: reinstallServer?.lastSeenVersion,
    localVersion: ZCODE_VERSION,
  });
  const reinstallAvailable =
    Boolean(reinstallProfile) && reinstallAvailability.visible && reinstallAvailability.enabled;

  const handleReinstallServer = async () => {
    if (!reinstallProfile || !pendingRemoteTarget || pendingRemoteTarget.kind === "server") return;
    const epoch = entryEpochRef.current;
    const confirmed = await confirmDialog(
      getSourceServerReinstallConfirmation({
        source:
          recognizedDeviceName ??
          activeProfileName ??
          formatRemoteLinkRailTarget(pendingRemoteTarget),
        version: ZCODE_VERSION,
        formatMessage: intl.formatMessage,
      }),
    );
    // 确认框打开期间用户可能已取消或改选目标，旧确认不能再发起重装。
    if (!confirmed || entryEpochRef.current !== epoch) return;
    // 复用更新链：运行中任务守卫与强制确认沿用更新；成功后按更新后的规则继续原连接，不再触发自动更新。
    if (await updateRequiredServer(reinstallProfile.profileId, pendingRemoteTarget)) {
      handleStartPendingRemoteConnection(true);
    }
  };

  const handleBackToConnection = async () => {
    if (!connectedSessionId) {
      return;
    }

    resetFeedback();
    try {
      await onCancelSession(connectedSessionId);
      setConnectedSessionId(null);
      updateConnectingRequestId(null);
      resetConnectionLogs();
      setCurrentStep("settings");
    } catch (sessionError) {
      setError(getErrorMessage(sessionError));
    }
  };

  const handleSelectDirectory = async (path: string) => {
    if (!connectedSessionId || selectingDirectoryRef.current) {
      return;
    }

    // Bugfix: 选中远程目录后还要做 realpath、provider 同步、session 持久化和任务列表刷新。
    // 这些异步步骤之前没有独立的提交中状态，用户会看到按钮无响应；这里在入口设置状态并用 ref 防重复提交。
    const epoch = entryEpochRef.current;
    selectingDirectoryRef.current = true;
    setSelectingDirectory(true);
    resetFeedback();
    try {
      await onSelectProject(connectedSessionId, path, localWorkspacePath);
      if (entryEpochRef.current !== epoch) return;
      pendingCompletionIntentRef.current = {};
      minimizedRef.current = false;
      setDirectoryPath("");
      resetConnectionLogs();
      setCurrentStep("device");
      setConnectedSessionId(null);
      updatePendingRemoteTarget(null);
      updateConnectingRequestId(null);
      applyOpenState(false);
    } catch (selectionError) {
      if (entryEpochRef.current !== epoch) return;
      const failureState = getRemoteConnectionDirectoryFailureState({
        connectedSessionId,
        // 事件处理器只在失败时读取一次最新 snapshot，避免为了回调判断新增重复 Zustand 订阅。
        sessionStillRegistered: Boolean(
          useRemoteWorkspaceSessionStore.getState().sessionsById[connectedSessionId],
        ),
      });
      if (!failureState.connectedSessionId) {
        setConnectedSessionId(null);
        setCurrentStep(failureState.step);
        updateConnectingRequestId(null);
      }
      setError(formatRemoteWorkspaceActionError(selectionError, intl.formatMessage));
    } finally {
      if (entryEpochRef.current === epoch) resetDirectorySelectionState();
    }
  };

  const acceptInitialFailure = (
    target: RemoteTarget,
    initialFailure?: RemoteConnectionOpenPreference["initialFailure"],
  ) => {
    if (!initialFailure) return false;
    if (initialFailure.code === "source-server-upgrade-required" && initialFailure.failedTarget) {
      target = { ...target, ...initialFailure.failedTarget };
    }
    if (
      (initialFailure.code === "source-server-install-required" ||
        initialFailure.code === "source-server-upgrade-required") &&
      target.kind === "wsl"
    ) {
      target = initialFailure.resolvedWslTarget ?? target;
    }
    updatePendingRemoteTarget(target);
    setKind(target.kind);
    if (target.kind === "ssh") {
      setHost(target.host);
      setPort(String(target.port ?? 22));
      setUsername(target.username);
      setPassword(target.password ?? "");
      setPrivateKeyPath(target.privateKeyPath ?? "");
      setPrivateKeyPassphrase(target.privateKeyPassphrase ?? "");
      setSshAuthMethod(target.privateKeyPath ? "privateKey" : "password");
      setAssetInstallMode(target.assetInstallMode ?? DEFAULT_REMOTE_ASSET_INSTALL_MODE);
    } else if (target.kind === "wsl") {
      setWslDistro(target.distro ?? "");
      setWslUser(target.user ?? "");
    } else if (target.kind === "docker") {
      setDockerContainer(target.container);
      setManualDockerContainer(target.container);
    } else {
      setServerUrl(target.url);
      setServerName(target.name ?? "");
      setServerToken(target.token ?? "");
    }
    setCurrentStep("connecting");
    setWorkspaceStepPath(
      resolveWorkspaceStepPath(
        pendingCompletionIntentRef.current.preferredDirectoryPath ?? preferredDirectoryPath,
      ),
    );
    setErrorCode(initialFailure.code);
    setRawError(initialFailure.message);
    setError(
      formatRemoteConnectionError({
        fallback: initialFailure.message,
        reasonCode: initialFailure.code,
        formatMessage: intl.formatMessage,
      }),
    );
    if (initialFailure.code === "source-server-install-required")
      setPendingInstallConfirmation(target);
    if (initialFailure.code === "source-server-upgrade-required" && target.kind !== "server") {
      void resumeRequiredServerUpdate(
        target,
        pendingCompletionIntentRef.current,
        entryEpochRef.current,
        false,
        initialFailure.profileId,
      );
    }
    return true;
  };

  const handleSelectProfile = (
    profile: ConnectionProfile,
    preferredDirectoryPath?: string,
    selectOptions?: {
      initialFailure?: RemoteConnectionOpenPreference["initialFailure"];
      directToDirectory?: boolean;
      localWorkspacePath?: string;
    },
  ) => {
    const entryEpoch = ++entryEpochRef.current;
    resetFeedback();
    setPendingInstallConfirmation(null);
    setUpgradeProfileId(null);
    setDowngradeProfileId(null);
    // 凭据缺失时也保留目录意图，不能等真正拨号才记录。
    pendingCompletionIntentRef.current = { preferredDirectoryPath, options: selectOptions };
    // Bug 原因：下面在拨号前就进入连接屏（读取或补凭据），阶段数必须同时按本次目录意图计算。
    setWorkspaceStepPath(resolveWorkspaceStepPath(preferredDirectoryPath));
    setDirectoryPath("");
    setActiveProfileName(profile.displayName);
    setRecognizedSourceServerId(profile.sourceServerId);
    setRecognizedDeviceName(
      sourceManagementSnapshot?.servers.find(
        (server) => server.sourceServerId === profile.sourceServerId,
      )?.displayName,
    );
    // Bug 原因：外部连接入口过去先在原界面直接执行 connectProfile，导致 toast、静默连接和
    // 弹窗进度三套反馈并存。精确 Profile intent 在加载凭据前就进入连接屏，后续安装/升级/
    // 失败/重试全部由同一个连接步骤承接。
    setCurrentStep("connecting");
    void (async () => {
      try {
        const target = buildRemoteTargetFromProfile(profile);
        const failure = selectOptions?.initialFailure;
        if (
          failure?.code === "source-server-upgrade-required" &&
          failure.failedTarget &&
          !isSameSourceServerUpdateTarget(target, failure.failedTarget)
        ) {
          // 新 Profile 的凭据也不能混入旧失败目标；先交回原身份，让恢复校验提供显式重试。
          acceptInitialFailure(failure.failedTarget, failure);
          return;
        }
        setKind(target.kind);
        // Bug 原因：设备首屏之前只把 Profile 的非敏感 metadata 传给 Host，
        // Host manager.connect 不会替 UI 解析 credential refs，密码线路因此必然认证失败。
        const credentials = await loadConnectionProfileCredentials({
          profile,
          loadCredential: baseServices.credentialService.load,
        });
        if (entryEpochRef.current !== entryEpoch) return;
        if (target.kind === "ssh") {
          const hasPasswordAuth = Boolean(credentials?.password);
          const expectsPrivateKeyPassphrase =
            profile.target.kind === "ssh" &&
            Boolean(profile.target.privateKeyPassphraseCredentialKey);
          const hasPrivateKeyAuth = Boolean(
            target.privateKeyPath &&
            (!expectsPrivateKeyPassphrase || credentials?.privateKeyPassphrase),
          );
          if (!hasPasswordAuth && !hasPrivateKeyAuth) {
            // Bug 原因：Profile ref 存在但 value 缺失时，旧路径仍以空认证 target 发起 SSH，
            // 把“需要交互凭据”误报成服务端认证失败。认证链不完整必须在网络调用前 fail closed。
            updatePendingRemoteTarget(target);
            // 补凭据时仍保留原线路配置，返回设置不能变成空白的新连接。
            setKind("ssh");
            // 自动换目标不能混用常驻表单中上一设备的凭据，缺凭据只能重新输入。
            setPassword("");
            setPrivateKeyPassphrase("");
            setServerToken("");
            setHost(target.host);
            setPort(String(target.port ?? 22));
            setUsername(target.username);
            setPrivateKeyPath(target.privateKeyPath ?? "");
            setSshAuthMethod(target.privateKeyPath ? "privateKey" : "password");
            setAssetInstallMode(target.assetInstallMode ?? DEFAULT_REMOTE_ASSET_INSTALL_MODE);
            setErrorCode("credentials-required");
            setError(intl.formatMessage({ id: "remote.error.credentialsRequired" }));
            return;
          }
        }
        const targetWithCredentials =
          target.kind === "ssh" && credentials
            ? {
                ...target,
                ...(credentials.password ? { password: credentials.password } : {}),
                ...(credentials.privateKeyPassphrase
                  ? {
                      privateKeyPassphrase: credentials.privateKeyPassphrase,
                    }
                  : {}),
              }
            : target;
        // 已保存线路可能直接进入连接屏；返回修改用户名/密钥时必须编辑这条线路，而非旧表单草稿。
        if (targetWithCredentials.kind === "ssh") {
          setHost(targetWithCredentials.host);
          setPort(String(targetWithCredentials.port ?? 22));
          setUsername(targetWithCredentials.username);
          setPrivateKeyPath(targetWithCredentials.privateKeyPath ?? "");
          setSshAuthMethod(targetWithCredentials.privateKeyPath ? "privateKey" : "password");
          setPassword(targetWithCredentials.password ?? "");
          setPrivateKeyPassphrase(targetWithCredentials.privateKeyPassphrase ?? "");
          setAssetInstallMode(
            targetWithCredentials.assetInstallMode ?? DEFAULT_REMOTE_ASSET_INSTALL_MODE,
          );
        }
        updatePendingRemoteTarget(targetWithCredentials);
        if (acceptInitialFailure(targetWithCredentials, selectOptions?.initialFailure)) return;
        await startRemoteConnection(
          targetWithCredentials,
          false,
          preferredDirectoryPath,
          selectOptions,
        );
      } catch (cause) {
        if (entryEpochRef.current !== entryEpoch) return;
        setError(getErrorMessage(cause));
        setCurrentStep("connecting");
      }
    })();
  };
  return {
    acceptInitialFailure,
    handleSelectProfile,
    handleConfirmInstall,
    handleCancelInstall,
    cancelOwnedSourceUpdate,
    handleCancelConnection,
    handleStartPendingRemoteConnection,
    handleUpgradeRequiredServer,
    handleDowngradeServer,
    reinstallAvailable,
    handleReinstallServer,
    handleBackToConnection,
    handleSelectDirectory,
  };
}

export type ConnectionActions = ReturnType<typeof createConnectionActions>;
