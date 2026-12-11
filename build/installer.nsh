!define MUI_PAGE_CUSTOMFUNCTION_SHOW branchSyncInstallShow

!macro customHeader
  Function branchSyncInstallShow
    ${if} ${isUpdated}
      !insertmacro MUI_HEADER_TEXT "正在更新 Branch Sync" "安装完成后，应用将自动启动。"
      SendMessage $HWNDPARENT ${WM_SETTEXT} 0 "STR:正在更新 Branch Sync ${VERSION}"
    ${else}
      !insertmacro MUI_HEADER_TEXT "正在安装 Branch Sync" "请稍候，安装完成后应用将自动启动。"
      SendMessage $HWNDPARENT ${WM_SETTEXT} 0 "STR:正在安装 Branch Sync ${VERSION}"
    ${endIf}
  FunctionEnd
!macroend
