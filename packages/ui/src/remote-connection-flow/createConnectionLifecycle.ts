import { getSourceServerUpdateTarget, type RemoteTarget } from "@zcode/shared";
import { getErrorMessage } from "@/lib/errorMessage.js";
import { formatRemoteConnectionError } from "@/lib/remoteConnectionPresentation.js";
import { runSourceServerUpdate } from "@/lib/sourceServerUpdateAction.js";
import type { ConnectionState } from "@/remote-connection-flow/useConnectionState.js";

/** 关闭、放弃和更新共用入口代次。事件发生时使用本次渲染的回调，避免旧闭包释放新会话。 */
export function createConnectionLifecycle(state: ConnectionState) {
  const {
    addingDevice,
    intl,
    confirmDialog,
    cancelPendingRemoteConnection,
    applyOpenState,
    loading,
    setLoading,
    minimizedRef,
    setDiscardPending,
    setCompletionRunning,
    setBlockedCompletion,
    pendingBackgroundCompletion,
    setBackgroundReady,
    setAliasCredentialsPending,
    entryEpochRef,
    refreshingIntentRef,
    setRefreshingIntent,
    cancelActiveTrace,
    setError,
    setErrorCode,
    setRawError,
    setFocusCredentials,
    setDirectoryPath,
    consumedKindPreferenceRef,
    setCurrentStep,
    currentStep,
    ownsConnectedSessionRef,
    connectedSessionId,
    connectedSessionIdRef,
    setConnectedSessionId,
    connectingRequestId,
    setPendingInstallConfirmation,
    setUpgradeProfileId,
    setDowngradeProfileId,
    upgradeLoading,
    setUpgradeLoading,
    ownedUpdateEpochRef,
    setPendingForceUpdate,
    forceDecisionRef,
    settleForceUpdate,
    setRecognizedDeviceName,
    setRecognizedSourceServerId,
    setActiveProfileName,
    consumedPreferredSourceServerIdRef,
    consumedPreferredProfileIdRef,
    consumedPreferredTargetRef,
    pendingCompletionIntentRef,
    resetConnectionLogs,
    setWorkspaceStepPath,
    sourceManagement,
    applySourceManagementSnapshot,
    updateConnectingRequestId,
    updatePendingRemoteTarget,
    resetFeedback,
    resetDirectorySelectionState,
    handleCancelSession,
  } = state;
  const { onCancelled } = state.normalized;
  const { resetDraft } = state.form;
  const closeDialog = (options?: { preserveSession?: boolean; keepOpen?: boolean }) => {
    settleForceUpdate(false);
    cancelActiveTrace();
    entryEpochRef.current += 1;
    setBlockedCompletion(null);
    setCompletionRunning(false);
    minimizedRef.current = false;
    pendingBackgroundCompletion.current = null;
    setBackgroundReady(false);
    refreshingIntentRef.current = null;
    setRefreshingIntent(false);
    resetDraft();
    setDirectoryPath("");
    consumedKindPreferenceRef.current = null;
    consumedPreferredSourceServerIdRef.current = null;
    consumedPreferredProfileIdRef.current = null;
    consumedPreferredTargetRef.current = null;
    setAliasCredentialsPending(false);
    setFocusCredentials(false);
    // 关闭确认可能早于连接完成，异步确认后必须释放当前 attachment，不能读旧闭包。
    const sessionId = connectedSessionIdRef.current;
    if (!options?.preserveSession && sessionId && ownsConnectedSessionRef.current) {
      void handleCancelSession(sessionId);
    } else if (!options?.preserveSession && loading && currentStep === "connecting") {
      // Bugfix: 连接过程里 sessionId 尚未返回时，关闭弹窗会只重置 UI；这里补上显式取消，确保后台下载同步停止。
      void cancelPendingRemoteConnection(connectingRequestId ?? undefined);
    }
    resetFeedback();
    setLoading(false);
    resetDirectorySelectionState();
    resetConnectionLogs();
    setCurrentStep(addingDevice ? "settings" : "device");
    setConnectedSessionId(null);
    ownsConnectedSessionRef.current = false;
    updatePendingRemoteTarget(null);
    setPendingInstallConfirmation(null);
    setUpgradeProfileId(null);
    setDowngradeProfileId(null);
    setUpgradeLoading(false);
    setRecognizedDeviceName(undefined);
    setRecognizedSourceServerId(undefined);
    setActiveProfileName(undefined);
    pendingCompletionIntentRef.current = {};
    // Bug 原因：SSHDialog 常驻挂载，关闭时不清空会让下一次连接沿用上一次的“打开项目目录”这一步。
    setWorkspaceStepPath(undefined);
    updateConnectingRequestId(null);
    if (!options?.keepOpen) applyOpenState(false);
  };

  const confirmRemoteFlowDiscard = async () => {
    if (currentStep === "connecting" && loading) {
      return confirmDialog({
        title: intl.formatMessage({ id: "remote.connectingConfirmTitle" }),
        description: intl.formatMessage({
          id: "remote.connectingConfirmDescription",
        }),
        confirmLabel: intl.formatMessage({ id: "remote.stopConnecting" }),
        cancelLabel: intl.formatMessage({ id: "common.cancel" }),
      });
    }
    if (!connectedSessionId) {
      return true;
    }
    return confirmDialog({
      title: intl.formatMessage({ id: "remote.connectedConfirmTitle" }),
      description: intl.formatMessage({
        id: "remote.connectedConfirmDescription",
      }),
      confirmLabel: intl.formatMessage({ id: "remote.leaveConnectedSession" }),
      cancelLabel: intl.formatMessage({ id: "common.cancel" }),
    });
  };

  const withConfirmedDiscard = async (discard: () => void | Promise<void>) => {
    const epoch = entryEpochRef.current;
    setDiscardPending(true);
    try {
      const confirmed = await confirmRemoteFlowDiscard();
      if (confirmed && entryEpochRef.current === epoch) await discard();
    } finally {
      setDiscardPending(false);
    }
  };
  const handleCloseRequest = (beforeClose?: () => void) =>
    withConfirmedDiscard(() => {
      beforeClose?.();
      const background = minimizedRef.current;
      closeDialog();
      onCancelled?.(background);
    });
  // Bug 原因（ZCT-2116085848489570304）：更新进行中关闭向导只撤销本流程的意图，远端更新照常进行；
  // 更新完成后既不重连也不打开原项目。本机停不了远端更新，所以对话框的关闭（标题栏、Esc、遮罩、
  // 底部关闭）此时等同收起，保留原意图，完成后按后台完成提示继续。后台卡片的「取消」仍放弃意图。
  // Bug 原因（同工单复审）：这里曾只看 upgradeLoading，确认身份也会置它，关闭被当成收起，确认返回后
  // 在后台继续连接。只有本向导发起的更新才例外，确认身份中关闭仍撤销意图。
  const handleDismissRequest = () => {
    if (upgradeLoading && ownedUpdateEpochRef.current === entryEpochRef.current) {
      minimizedRef.current = true;
      applyOpenState(false);
      return;
    }
    void handleCloseRequest();
  };

  const updateRequiredServer = async (
    profileId: string,
    target: Exclude<RemoteTarget, { kind: "server" }>,
    allowDowngrade = false,
  ): Promise<boolean> => {
    if (!sourceManagement || upgradeLoading) return false;
    const epoch = entryEpochRef.current;
    const isCurrent = () => entryEpochRef.current === epoch;
    ownedUpdateEpochRef.current = epoch;
    setUpgradeLoading(true);
    try {
      const next = await runSourceServerUpdate({
        management: sourceManagement,
        profileId,
        expectedTarget: getSourceServerUpdateTarget(target),
        allowDowngrade,
        confirmForce: async () => {
          if (!isCurrent()) return false;
          // 清单只是确认的附加信息，读取失败不能绕过或替换 force=false 守卫。
          const snapshot = await sourceManagement.getSnapshot().catch(() => undefined);
          if (!isCurrent()) return false;
          if (snapshot) applySourceManagementSnapshot(snapshot);
          const tasks = snapshot?.states.find(
            (state) => state.profileId === profileId,
          )?.runningTasks;
          setPendingForceUpdate({ tasks });
          return await new Promise<boolean>((resolve) => {
            forceDecisionRef.current = resolve;
          });
        },
      });
      if (!isCurrent() || !next) return false;
      applySourceManagementSnapshot(next);
      setError("");
      setErrorCode(undefined);
      setRawError(undefined);
      return true;
    } catch (updateError) {
      if (!isCurrent()) return false;
      const failure = updateError as {
        code?: unknown;
        retryable?: unknown;
      };
      if (failure.code === "remote-target-changed") {
        setUpgradeProfileId(null);
        setDowngradeProfileId(null);
        setErrorCode(undefined);
        setRawError(undefined);
        setError(intl.formatMessage({ id: "project.connectionUnavailable" }));
        return false;
      }
      setErrorCode(typeof failure.code === "string" ? failure.code : undefined);
      setRawError(getErrorMessage(updateError));
      setError(
        formatRemoteConnectionError({
          fallback: getErrorMessage(updateError),
          reasonCode: typeof failure.code === "string" ? failure.code : undefined,
          retryable: typeof failure.retryable === "boolean" ? failure.retryable : undefined,
          formatMessage: intl.formatMessage,
        }),
      );
      return false;
    } finally {
      if (ownedUpdateEpochRef.current === epoch) ownedUpdateEpochRef.current = null;
      if (isCurrent()) setUpgradeLoading(false);
    }
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      minimizedRef.current = false;
      applyOpenState(true);
      return;
    }

    handleDismissRequest();
  };

  const resumeBackground = () => {
    const finish = pendingBackgroundCompletion.current;
    if (!finish) {
      handleOpenChange(true);
      return;
    }
    const operationEpoch = entryEpochRef.current;
    // 先消费再运行，重复按钮和旧 toast 不能重复恢复。
    pendingBackgroundCompletion.current = null;
    minimizedRef.current = false;
    // 通知继续曾跳过前台通知，资格查询期间原草稿仍可发送；先由原 owner 恢复禁发，再等待 IO。
    applyOpenState(true);
    setBackgroundReady(false);
    setCompletionRunning(true);
    void finish()
      .catch((cause) => {
        // 快照读取也可能延迟失败；取消或换入口后不能用旧错误重新打开弹窗。
        if (entryEpochRef.current !== operationEpoch) return;
        setError(getErrorMessage(cause));
        setCurrentStep("connecting");
        // 显式继续也会等待资格 IO；用户再次收起后，迟到错误只能更新原后台操作。
        if (!minimizedRef.current) applyOpenState(true);
      })
      .finally(() => {
        if (entryEpochRef.current === operationEpoch) setCompletionRunning(false);
      });
  };
  return {
    closeDialog,
    updateRequiredServer,
    resumeBackground,
    withConfirmedDiscard,
    handleCloseRequest,
    handleDismissRequest,
    handleOpenChange,
  };
}

export type ConnectionLifecycle = ReturnType<typeof createConnectionLifecycle>;
