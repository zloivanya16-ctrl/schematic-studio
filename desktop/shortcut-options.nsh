!include "nsDialogs.nsh"

!ifndef BUILD_UNINSTALLER
  Var studioStartChoice
  Var studioDesktopChoice
  Var studioChoiceScope
  Var studioStartBox
  Var studioDesktopBox

  LangString studioTitle 1049 "Ярлыки"
  LangString studioSubtitle 1049 "Выберите, откуда открывать «Мастерскую схем»."
  LangString studioStartLabel 1049 "Добавить ярлык в меню «Пуск»"
  LangString studioDesktopLabel 1049 "Добавить ярлык на рабочий стол"
  LangString studioTitle 1033 "Shortcuts"
  LangString studioSubtitle 1033 "Choose where to add shortcuts to Schematic Studio."
  LangString studioStartLabel 1033 "Add a shortcut to the Start menu"
  LangString studioDesktopLabel 1033 "Add a shortcut to the desktop"
!endif

!macro customPageAfterChangeDir
  Page custom StudioShowShortcuts

  Function StudioLoadChoices
    ; A user can go back and change installation scope in the wizard.
    ${If} $studioStartChoice == ""
    ${OrIf} $studioChoiceScope != $installMode
      StrCpy $studioChoiceScope $installMode
      StrCpy $studioStartChoice ${BST_CHECKED}
      StrCpy $studioDesktopChoice ${BST_UNCHECKED}
      ReadRegStr $0 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" "InstallLocation"
      ${If} $0 != ""
        !insertmacro setLinkVars
        ${IfNot} ${FileExists} "$oldStartMenuLink"
          StrCpy $studioStartChoice ${BST_UNCHECKED}
        ${EndIf}
        ${If} ${FileExists} "$oldDesktopLink"
          StrCpy $studioDesktopChoice ${BST_CHECKED}
        ${EndIf}
      ${EndIf}
    ${EndIf}
  FunctionEnd

  Function StudioShowShortcuts
    Call StudioLoadChoices
    !insertmacro MUI_HEADER_TEXT "$(studioTitle)" "$(studioSubtitle)"
    nsDialogs::Create 1018
    Pop $0
    ${If} $0 == error
      Abort
    ${EndIf}
    ${NSD_CreateCheckbox} 0 8u 100% 14u "$(studioStartLabel)"
    Pop $studioStartBox
    ${NSD_CreateCheckbox} 0 30u 100% 14u "$(studioDesktopLabel)"
    Pop $studioDesktopBox
    ${NSD_SetState} $studioStartBox $studioStartChoice
    ${NSD_SetState} $studioDesktopBox $studioDesktopChoice
    ${NSD_OnClick} $studioStartBox StudioChoicesChanged
    ${NSD_OnClick} $studioDesktopBox StudioChoicesChanged
    nsDialogs::Show
  FunctionEnd

  Function StudioChoicesChanged
    Pop $0
    ${NSD_GetState} $studioStartBox $studioStartChoice
    ${NSD_GetState} $studioDesktopBox $studioDesktopChoice
  FunctionEnd
!macroend

!macro customInit
  Call StudioLoadChoices
!macroend

!macro studioRemoveShortcut link
  ${If} ${FileExists} "${link}"
    WinShell::UninstShortcut "${link}"
    Delete "${link}"
  ${EndIf}
!macroend

!macro studioApplyShortcut choice link
  ${If} ${choice} == ${BST_CHECKED}
    CreateShortCut "${link}" "$appExe" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
    WinShell::SetLnkAUMI "${link}" "${APP_ID}"
  ${Else}
    !insertmacro studioRemoveShortcut "${link}"
  ${EndIf}
!macroend

!macro customInstall
  ${If} ${isNoDesktopShortcut}
    StrCpy $studioDesktopChoice ${BST_UNCHECKED}
  ${EndIf}
  !insertmacro studioApplyShortcut $studioStartChoice "$newStartMenuLink"
  !insertmacro studioApplyShortcut $studioDesktopChoice "$newDesktopLink"
  StrCpy $launchLink "$appExe"
  ${If} ${FileExists} "$newStartMenuLink"
    StrCpy $launchLink "$newStartMenuLink"
  ${EndIf}
!macroend

!macro customUnInstall
  ${IfNot} ${isKeepShortcuts}
    !insertmacro studioRemoveShortcut "$oldStartMenuLink"
    !insertmacro studioRemoveShortcut "$oldDesktopLink"
  ${EndIf}
!macroend
