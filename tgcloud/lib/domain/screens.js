import { addressLabelFor } from './address-label.js';
import { formatCallbackData } from './callbacks.js';
import { isolateMixedDirection, translate, translations } from './i18n.js';
import { formatPickupInfo } from './pickup.js';

function holderNameFor(language, holderName, holderFlat) {
  if (holderName !== null && holderName !== undefined) return holderName;
  return addressLabelFor(language, holderFlat);
}

function button(language, key, callbackData) {
  return { text: translate(language, key, translations), callback_data: callbackData };
}

function householdAliasLabel(language, alias, currentMemberId) {
  if (alias.memberId === currentMemberId) {
    return translate(language, 'household_alias_you', translations, { name: alias.displayLabel });
  }
  if (alias.memberId !== null && alias.memberId !== undefined) {
    return translate(language, 'household_alias_telegram', translations, { name: alias.displayLabel });
  }
  return isolateMixedDirection(language, alias.displayLabel);
}

function keyboard(rows) {
  return { inline_keyboard: rows };
}

export function consentScreen(language, privacyUrl) {
  return {
    text: translate(language, 'consent_text', translations),
    reply_markup: keyboard([
      [{ text: translate(language, 'consent_privacy_button', translations), url: privacyUrl }],
      [button(language, 'consent_agree_button', 'consent:yes')],
    ]),
  };
}

export function privacyPolicyUnavailableScreen(language) {
  return { text: translate(language, 'privacy_policy_unavailable', translations) };
}

export function nameScreen(language) {
  return { text: translate(language, 'name_text', translations) };
}

export function flatConfirmScreen(language, flat) {
  return {
    text: translate(language, 'flat_confirm_text', translations, {
      flat: addressLabelFor(language, flat),
    }),
    reply_markup: keyboard([
      [button(language, 'flat_confirm_button', 'onboarding:flat:confirm')],
    ]),
  };
}

export function mainMenuScreen(language, name) {
  const text = name
    ? translate(language, 'main_menu_text', translations, { name })
    : translate(language, 'main_menu_text_fallback', translations);
  return {
    text,
    reply_markup: keyboard([
      [
        button(language, 'menu_received_button', 'pkg:new'),
        button(language, 'menu_mine_button', 'pkg:mine'),
      ],
      [
        button(language, 'menu_household_button', 'hh:open'),
        button(language, 'menu_pickup_button', 'times:open'),
      ],
      [
        button(language, 'menu_history_button', 'hist:open'),
        button(language, 'menu_account_button', 'acct:open'),
      ],
      [
        button(language, 'menu_legal_button', 'legal:open'),
      ],
    ]),
  };
}

export function inviteScreen(language, link) {
  return {
    text: translate(language, 'invite_text', translations, { link }),
    reply_markup: keyboard([
      [button(language, 'household_back_button', 'hh:open')],
    ]),
  };
}

export function fallbackScreen(language) {
  return {
    text: translate(language, 'fallback_text', translations),
    reply_markup: keyboard([
      [button(language, 'fallback_menu_button', 'menu:main')],
    ]),
  };
}

export function invitationInvalidScreen(language) {
  return { text: translate(language, 'invitation_invalid', translations) };
}

export function householdScreen(language, aliases, currentMemberId) {
  const lines = aliases
    .map((alias) => householdAliasLabel(language, alias, currentMemberId))
    .join('\n');
  return {
    text: translate(language, 'household_text', translations, { aliases: lines }),
    reply_markup: keyboard([
      [
        button(language, 'household_add_button', 'hh:add'),
        button(language, 'household_rename_button', 'hh:edit'),
      ],
      [button(language, 'household_remove_button', 'hh:remove')],
      [button(language, 'household_back_button', 'menu:main')],
    ]),
  };
}

export function householdAddScreen(language) {
  return {
    text: translate(language, 'household_add_text', translations),
    reply_markup: keyboard([
      [button(language, 'household_invite_button', 'hh:invite')],
      [button(language, 'household_cancel_button', 'hh:open')],
    ]),
  };
}

export function householdRenameScreen(language, aliases, currentMemberId) {
  return {
    text: translate(language, 'household_rename_text', translations),
    reply_markup: keyboard([
      ...aliases.map((alias) => [{
        text: householdAliasLabel(language, alias, currentMemberId),
        callback_data: formatCallbackData('hh:edit', alias.id),
      }]),
      [button(language, 'household_back_button', 'hh:open')],
    ]),
  };
}

export function householdEditScreen(language, currentLabel) {
  return {
    text: translate(language, 'household_edit_text', translations, { current_name: currentLabel }),
    reply_markup: keyboard([
      [button(language, 'household_cancel_button', 'hh:open')],
    ]),
  };
}

export function pickupScreen(language, info) {
  const rows = [
    [
      button(language, 'pickup_edit_times_button', 'times:edit'),
      button(language, 'pickup_edit_note_button', 'times:note'),
    ],
  ];
  if (info.note) {
    rows.push([button(language, 'pickup_remove_note_button', 'times:note:rm')]);
  }
  rows.push([button(language, 'pickup_back_button', 'menu:main')]);
  return {
    text: formatPickupInfo(language, info),
    reply_markup: keyboard(rows),
  };
}

export function pickupTimesEditScreen(language, times) {
  const lines = [translate(language, 'pickup_times_edit_text', translations)];
  if (times) {
    lines.push(translate(language, 'pickup_times_current', translations, { times }));
  }
  return {
    text: lines.join('\n'),
    reply_markup: keyboard([
      [button(language, 'pickup_cancel_button', 'times:open')],
    ]),
  };
}

export function pickupNoteEditScreen(language, note) {
  const current = note
    ? translate(language, 'pickup_note_current', translations, { note })
    : translate(language, 'pickup_note_example', translations);
  return {
    text: [
      translate(language, 'pickup_note_edit_text', translations),
      current,
      '',
      translate(language, 'pickup_note_warning', translations),
    ].join('\n'),
    reply_markup: keyboard([
      [button(language, 'pickup_cancel_button', 'times:open')],
    ]),
  };
}

export function receivedScreen(language) {
  return {
    text: translate(language, 'received_text', translations),
    reply_markup: keyboard([
      [button(language, 'received_back_button', 'menu:main')],
    ]),
  };
}

export function searchResultsScreen(language, query, matches) {
  const text = matches.length > 0
    ? translate(language, 'results_pick_text', translations)
    : translate(language, 'results_no_match_text', translations, { query });
  const rows = matches.map((match) => [{
    text: match.showFlat
      ? translate(language, 'results_label_with_flat', translations, {
        name: match.displayLabel,
        flat: addressLabelFor(language, match.flat),
      })
      : isolateMixedDirection(language, match.displayLabel),
    callback_data: formatCallbackData('pkg:for', match.id),
  }]);
  rows.push([button(language, 'results_search_again_button', 'pkg:new')]);
  rows.push([button(language, 'results_back_button', 'menu:main')]);
  return { text, reply_markup: keyboard(rows) };
}

export function sentScreen(language, {
  name,
  flat = null,
}) {
  const flatText = flat === null || flat === undefined
    ? ''
    : addressLabelFor(language, flat);
  const nameWithFlat = flatText
    ? translate(language, 'sent_name_with_flat', translations, { name, flat: flatText })
    : name;
  return {
    text: translate(language, 'sent_notified_text', translations, { name: nameWithFlat }),
    reply_markup: keyboard([
      [button(language, 'sent_back_button', 'menu:main')],
    ]),
  };
}

export function packageNotificationScreen(language, {
  personName,
  holderName,
  holderFlat,
  holderTimes = null,
  holderNote = null,
  packageId,
  planPackageId = null,
}) {
  const resolvedFlat = addressLabelFor(language, holderFlat);
  const resolvedName = holderNameFor(language, holderName, holderFlat);
  const paragraphs = [translate(language, 'package_notification_text', translations, {
    person_name: personName,
    holder_name: resolvedName,
    holder_flat: resolvedFlat,
  })];
  if (holderTimes) {
    paragraphs.push(
      `${translate(language, 'sent_times_heading', translations)}\n${isolateMixedDirection(language, holderTimes)}`,
    );
  }
  if (holderNote) {
    paragraphs.push(
      `${translate(language, 'sent_note_heading', translations, { name: resolvedName })}\n${isolateMixedDirection(language, holderNote)}`,
    );
  }
  const rows = [];
  if (planPackageId !== null) {
    rows.push([button(
      language,
      'package_plan_button',
      formatCallbackData('pkg:plan', planPackageId),
    )]);
  }
  rows.push([
    {
      text: translate(language, 'package_picked_up_button', translations),
      callback_data: formatCallbackData('pkg:picked', packageId),
    },
    button(language, 'package_mine_button', 'pkg:mine'),
  ]);
  return {
    text: paragraphs.join('\n\n'),
    reply_markup: keyboard(rows),
  };
}

export function mineScreen(language, packages) {
  const resolvedPackages = packages.map((pkg) => ({
    ...pkg,
    resolvedName: holderNameFor(language, pkg.holderName, pkg.holderFlat),
    resolvedFlat: addressLabelFor(language, pkg.holderFlat),
  }));
  const text = resolvedPackages.length > 0
    ? `${translate(language, 'mine_header', translations)}\n\n${resolvedPackages
      .map((pkg) => translate(language, 'mine_package_line', translations, {
        holder_name: pkg.resolvedName,
        holder_flat: pkg.resolvedFlat,
        time: pkg.receivedTime,
      }))
      .join('\n\n')}`
    : translate(language, 'mine_empty_text', translations);
  const rows = [];
  for (const pkg of resolvedPackages) {
    if (pkg.hasPlan) {
      rows.push([{
        text: translate(language, 'mine_plan_button', translations, {
          holder_name: pkg.resolvedName,
        }),
        callback_data: formatCallbackData('pkg:plan', pkg.id),
      }]);
    }
    rows.push([{
      text: translate(language, 'picked_up_from_button', translations, {
        holder_name: pkg.resolvedName,
      }),
      callback_data: formatCallbackData('pkg:picked', pkg.id),
    }]);
  }
  rows.push([button(language, 'mine_back_button', 'menu:main')]);
  return { text, reply_markup: keyboard(rows) };
}

export function isMineScreenText(text) {
  if (typeof text !== 'string') return false;
  return Object.values(translations).some((strings) => (
    text.startsWith(strings.mine_header)
    || text.startsWith(strings.mine_header.replace(/^📬\s*/u, ''))
    || text === strings.mine_empty_text
  ));
}

export function historyMenuScreen(language) {
  return {
    text: translate(language, 'history_text', translations),
    reply_markup: keyboard([
      [
        button(language, 'history_received_button', formatCallbackData('hist:received', 1)),
        button(language, 'history_held_button', formatCallbackData('hist:held', 1)),
      ],
      [button(language, 'history_back_button', 'menu:main')],
    ]),
  };
}

export function historyScreen(language, role, items, { page = 1, hasMore = false } = {}) {
  const held = role === 'held';
  const header = translate(language, held ? 'history_held_header' : 'history_received_header', translations);
  const lineKey = held ? 'history_held_line' : 'history_received_line';
  const emptyKey = held ? 'history_held_empty' : 'history_received_empty';
  const text = items.length > 0
    ? `${header}\n\n${items.map((item) => translate(language, lineKey, translations, held
      ? { recipient_label: item.recipientLabel, time: item.pickedUpTime }
      : {
        holder_name: holderNameFor(language, item.holderName, item.holderFlat),
        holder_flat: addressLabelFor(language, item.holderFlat),
        time: item.pickedUpTime,
      })).join('\n')}`
    : translate(language, emptyKey, translations);
  const route = held ? 'hist:held' : 'hist:received';
  const rows = [];
  if (page > 1) {
    rows.push([button(language, 'history_prev_button', formatCallbackData(route, page - 1))]);
  }
  if (hasMore) {
    rows.push([button(language, 'history_next_button', formatCallbackData(route, page + 1))]);
  }
  rows.push([button(language, 'history_back_button', 'hist:open')]);
  return { text, reply_markup: keyboard(rows) };
}

export function packageMarkedScreen(language, details = null) {
  const text = details
    ? translate(language, 'package_marked_detail_text', translations, {
      person_name: details.personName,
      holder_name: holderNameFor(language, details.holderName, details.holderFlat),
      holder_flat: addressLabelFor(language, details.holderFlat),
    })
    : translate(language, 'package_marked_text', translations);
  return {
    text,
    reply_markup: keyboard([
      [button(language, 'fallback_menu_button', 'menu:main')],
    ]),
  };
}

export function accountScreen(language, { paused = false } = {}) {
  const text = paused
    ? `${translate(language, 'account_text', translations)}\n\n${translate(language, 'account_paused_text', translations)}`
    : translate(language, 'account_text', translations);
  return {
    text,
    reply_markup: keyboard([
      [
        button(
          language,
          paused ? 'account_resume_button' : 'account_pause_button',
          paused ? 'acct:resume' : 'acct:pause',
        ),
        button(language, 'account_delete_button', 'acct:delete'),
      ],
      [button(language, 'account_back_button', 'menu:main')],
    ]),
  };
}

export function accountDeleteConfirmScreen(language) {
  return {
    text: translate(language, 'account_delete_confirm_text', translations),
    reply_markup: keyboard([
      [button(language, 'account_delete_confirm_button', 'acct:delete:confirm')],
      [button(language, 'account_cancel_button', 'acct:open')],
    ]),
  };
}

export function accountDeletedScreen(language) {
  return { text: translate(language, 'account_deleted_text', translations) };
}

export function householdRemoveScreen(language, removableAliases) {
  const textKey = removableAliases.length > 0
    ? 'household_remove_text'
    : 'household_remove_empty_text';
  return {
    text: translate(language, textKey, translations),
    reply_markup: keyboard([
      ...removableAliases.map((alias) => [{
        text: isolateMixedDirection(language, alias.displayLabel),
        callback_data: formatCallbackData('hh:rm', alias.id),
      }]),
      [button(language, 'household_back_button', 'hh:open')],
    ]),
  };
}
