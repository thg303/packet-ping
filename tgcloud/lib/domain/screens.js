import { addressLabelFor } from './address-label.js';
import { formatCallbackData, formatSupportViewCallback } from './callbacks.js';
import {
  htmlText,
  isolateMixedDirection,
  rawHtml,
  translate,
  translateHtml,
  translations,
} from './i18n.js';
import { formatPickupInfo } from './pickup.js';

function holderNameFor(language, holderName, holderFlat) {
  if (holderName !== null && holderName !== undefined) return holderName;
  return addressLabelFor(language, holderFlat);
}

function bold(text) {
  return `<b>${text}</b>`;
}

function italic(text) {
  return `<i>${text}</i>`;
}

function boldFirstLine(text) {
  const newline = text.indexOf('\n');
  if (newline === -1) return bold(text);
  return `${bold(text.slice(0, newline))}${text.slice(newline)}`;
}

function stripHtmlTags(text) {
  return String(text).replace(/<\/?[a-z][^>]*>/gi, '');
}

function button(language, key, callbackData) {
  return { text: translate(language, key, translations), callback_data: callbackData };
}

function householdAliasButtonLabel(language, alias, currentMemberId) {
  if (alias.memberId === currentMemberId) {
    return translate(language, 'household_alias_you', translations, { name: alias.displayLabel });
  }
  if (alias.memberId !== null && alias.memberId !== undefined) {
    return translate(language, 'household_alias_telegram', translations, { name: alias.displayLabel });
  }
  return isolateMixedDirection(language, alias.displayLabel);
}

function householdAliasTextLabel(language, alias, currentMemberId) {
  if (alias.memberId === currentMemberId) {
    return translateHtml(language, 'household_alias_you', translations, { name: alias.displayLabel });
  }
  if (alias.memberId !== null && alias.memberId !== undefined) {
    return translateHtml(language, 'household_alias_telegram', translations, { name: alias.displayLabel });
  }
  return htmlText(language, alias.displayLabel);
}

function keyboard(rows) {
  return { inline_keyboard: rows };
}

export function consentScreen(language, privacyUrl) {
  return {
    text: boldFirstLine(translate(language, 'consent_text', translations)),
    reply_markup: keyboard([
      [{ text: translate(language, 'consent_privacy_button', translations), url: privacyUrl }],
      [button(language, 'consent_agree_button', 'consent:yes')],
    ]),
  };
}

export function privacyPolicyUnavailableScreen(language) {
  return { text: translate(language, 'privacy_policy_unavailable', translations) };
}

export function legalScreen(language, privacyUrl) {
  return {
    text: bold(translate(language, 'legal_text', translations)),
    reply_markup: keyboard([
      ...(privacyUrl ? [[{
        text: translate(language, 'legal_privacy_button', translations),
        url: privacyUrl,
      }]] : []),
      [button(language, 'legal_back_button', 'menu:main')],
    ]),
  };
}

export function nameScreen(language) {
  return { text: boldFirstLine(translate(language, 'name_text', translations)) };
}

export function flatConfirmScreen(language, flat, {
  hasPlan = false,
  organizerContact = null,
  organizerTelegramUsername = null,
} = {}) {
  const label = addressLabelFor(language, flat);
  const paragraphs = [
    `${bold(translate(language, 'flat_confirm_heading', translations))}\n${htmlText(language, label)}`,
  ];
  if (hasPlan) {
    paragraphs.push(translate(language, 'flat_confirm_plan_note', translations));
  }
  const contactDisplay = organizerTelegramUsername
    ? `@${organizerTelegramUsername}`
    : organizerContact;
  paragraphs.push(contactDisplay
    ? translateHtml(language, 'flat_confirm_wrong_contact', translations, {
      organizer_contact: contactDisplay,
    })
    : translate(language, 'flat_confirm_wrong', translations));
  return {
    text: paragraphs.join('\n\n'),
    reply_markup: keyboard([
      [button(language, 'flat_confirm_button', 'onboarding:flat:confirm')],
      [button(language, 'flat_confirm_back_button', 'onboarding:name:back')],
    ]),
  };
}

export function mainMenuScreen(language, name, flat) {
  const flatLabel = addressLabelFor(language, flat);
  let text;
  if (flatLabel) {
    text = translateHtml(
      language,
      name ? 'main_menu_text_with_flat' : 'main_menu_text_fallback_with_flat',
      translations,
      name ? { name, flat: flatLabel } : { flat: flatLabel },
    );
  } else {
    text = name
      ? translateHtml(language, 'main_menu_text', translations, { name })
      : translate(language, 'main_menu_text_fallback', translations);
  }
  return {
    text,
    reply_markup: keyboard([
      [
        button(language, 'menu_received_button', 'pkg:new'),
        button(language, 'menu_packages_button', 'pkg:home'),
      ],
      [
        button(language, 'menu_household_button', 'hh:open'),
        button(language, 'menu_pickup_button', 'times:open'),
      ],
      [
        button(language, 'menu_account_button', 'acct:open'),
        button(language, 'menu_legal_button', 'legal:open'),
      ],
      [button(language, 'menu_help_button', 'support:open')],
    ]),
  };
}

export function helpScreen(language, {
  configured = false,
  requests = [],
  page = 1,
  hasMore = false,
} = {}) {
  const baseText = translate(language, configured ? 'help_text' : 'help_unavailable_text', translations);
  const text = requests.length > 0
    ? `${baseText}\n\n${bold(translate(language, 'support_requests_heading', translations))}`
    : baseText;
  const rows = requests.map((item) => [{
    text: translate(language, 'support_request_button', translations, {
      date: item.when,
      status: translate(
        language,
        item.status === 'open' ? 'support_status_open' : 'support_status_closed',
        translations,
      ),
    }),
    callback_data: formatSupportViewCallback(item.id, 1),
  }]);
  const paging = [];
  if (page > 1) {
    paging.push(button(language, 'history_prev_button', formatCallbackData('support:list', page - 1)));
  }
  if (hasMore) {
    paging.push(button(language, 'history_next_button', formatCallbackData('support:list', page + 1)));
  }
  if (paging.length > 0) rows.push(paging);
  if (configured) rows.push([button(language, 'support_ask_button', 'support:new')]);
  rows.push([button(language, 'history_back_button', 'menu:main')]);
  return { text, reply_markup: keyboard(rows) };
}

function supportMessageBlock(language, message) {
  const senderKey = message.authorRole === 'organizer' ? 'support_thread_support' : 'support_thread_you';
  const sender = translate(language, senderKey, translations);
  const parts = [];
  if (message.kind === 'photo') parts.push(translate(language, 'support_thread_photo', translations));
  if (message.text) parts.push(htmlText(language, message.text));
  return `${bold(sender)} · ${message.when}\n${parts.join('\n')}`;
}

export function supportThreadScreen(
  language,
  thread,
  messages,
  { page = 1, hasOlder = false, configured = false } = {},
) {
  const status = translate(
    language,
    thread.status === 'open' ? 'support_status_open' : 'support_status_closed',
    translations,
  );
  const header = `${bold(translate(language, 'support_thread_heading', translations))} · ${status}`;
  const body = messages.length > 0
    ? messages.map((message) => supportMessageBlock(language, message)).join('\n\n')
    : translate(language, 'support_thread_empty', translations);
  const rows = [];
  const paging = [];
  if (page > 1) {
    paging.push(button(language, 'support_newer_button', formatSupportViewCallback(thread.id, page - 1)));
  }
  if (hasOlder) {
    paging.push(button(language, 'support_older_button', formatSupportViewCallback(thread.id, page + 1)));
  }
  if (paging.length > 0) rows.push(paging);
  if (thread.status === 'open') {
    const actions = [];
    if (configured) {
      actions.push(button(language, 'support_reply_button', formatCallbackData('support:reply', thread.id)));
    }
    actions.push(button(language, 'support_close_button', formatCallbackData('support:close', thread.id)));
    rows.push(actions);
  }
  rows.push([button(language, 'history_back_button', 'support:open')]);
  return { text: `${header}\n\n${body}`, reply_markup: keyboard(rows) };
}

export function supportUnavailableScreen(language) {
  return {
    text: translate(language, 'support_unavailable_text', translations),
    reply_markup: keyboard([
      [button(language, 'history_back_button', 'menu:main')],
    ]),
  };
}

export function supportPromptScreen(language, { reply = false } = {}) {
  return {
    text: translate(
      language,
      reply ? 'support_reply_prompt_text' : 'support_prompt_text',
      translations,
    ),
  };
}

export function supportSentScreen(language, threadId) {
  return {
    text: translate(language, 'support_sent_text', translations),
    reply_markup: keyboard([
      [button(language, 'support_close_button', formatCallbackData('support:close', threadId))],
      [button(language, 'history_back_button', 'menu:main')],
    ]),
  };
}

export function supportReplySentScreen(language, threadId) {
  return {
    text: translate(language, 'support_reply_sent_text', translations),
    reply_markup: keyboard([
      [button(language, 'support_close_button', formatCallbackData('support:close', threadId))],
      [button(language, 'history_back_button', 'menu:main')],
    ]),
  };
}

export function supportClosedScreen(language) {
  return {
    text: translate(language, 'support_closed_text', translations),
    reply_markup: keyboard([
      [button(language, 'history_back_button', 'menu:main')],
    ]),
  };
}

export function supportReplyScreen(language, message, threadId) {
  const heading = bold(translate(language, 'support_reply_heading', translations));
  return {
    text: message ? `${heading}\n\n${htmlText(language, message)}` : heading,
    reply_markup: keyboard([
      [
        button(language, 'support_reply_button', formatCallbackData('support:reply', threadId)),
        button(language, 'support_close_button', formatCallbackData('support:close', threadId)),
      ],
    ]),
  };
}

export function packagesHubScreen(language) {
  return {
    text: bold(translate(language, 'packages_hub_text', translations)),
    reply_markup: keyboard([
      [
        button(language, 'menu_mine_button', 'pkg:mine'),
        button(language, 'menu_held_button', formatCallbackData('pkg:held', 1)),
      ],
      [button(language, 'menu_history_button', 'hist:open')],
      [button(language, 'history_back_button', 'menu:main')],
    ]),
  };
}

export function inviteScreen(language) {
  return {
    text: translate(language, 'invite_text', translations),
    reply_markup: keyboard([
      [button(language, 'household_back_button', 'hh:open')],
    ]),
  };
}

export function inviteForwardScreen(language, link) {
  return {
    text: translateHtml(language, 'invite_forward_text', translations, { link }),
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
    .map((alias) => `• ${householdAliasTextLabel(language, alias, currentMemberId)}`)
    .join('\n');
  return {
    text: translateHtml(language, 'household_text', translations, { aliases: rawHtml(lines) }),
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
    text: boldFirstLine(translate(language, 'household_add_text', translations)),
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
        text: householdAliasButtonLabel(language, alias, currentMemberId),
        callback_data: formatCallbackData('hh:edit', alias.id),
      }]),
      [button(language, 'household_back_button', 'hh:open')],
    ]),
  };
}

export function householdEditScreen(language, currentLabel) {
  return {
    text: translateHtml(language, 'household_edit_text', translations, { current_name: currentLabel }),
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
  const lines = [bold(translate(language, 'pickup_times_edit_text', translations))];
  if (times) {
    lines.push(translateHtml(language, 'pickup_times_current', translations, { times }));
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
    ? translateHtml(language, 'pickup_note_current', translations, { note })
    : translate(language, 'pickup_note_example', translations);
  return {
    text: [
      bold(translate(language, 'pickup_note_edit_text', translations)),
      current,
      '',
      italic(translate(language, 'pickup_note_warning', translations)),
    ].join('\n'),
    reply_markup: keyboard([
      [button(language, 'pickup_cancel_button', 'times:open')],
    ]),
  };
}

export function receivedScreen(language) {
  return {
    text: boldFirstLine(translate(language, 'received_text', translations)),
    reply_markup: keyboard([
      [button(language, 'received_back_button', 'menu:main')],
    ]),
  };
}

export function searchResultsScreen(language, query, matches, { editPackageId = null } = {}) {
  const text = matches.length > 0
    ? bold(translate(language, 'results_pick_text', translations))
    : translateHtml(language, 'results_no_match_text', translations, { query });
  const rows = matches.map((match) => [{
    text: match.showFlat
      ? translate(language, 'results_label_with_flat', translations, {
        name: match.displayLabel,
        flat: addressLabelFor(language, match.flat),
      })
      : isolateMixedDirection(language, match.displayLabel),
    callback_data: editPackageId
      ? formatCallbackData('pkg:reassign', match.id)
      : formatCallbackData('pkg:for', match.id),
  }]);
  rows.push([button(
    language,
    'results_search_again_button',
    editPackageId ? formatCallbackData('pkg:edit', editPackageId) : 'pkg:new',
  )]);
  rows.push([button(
    language,
    'results_back_button',
    editPackageId ? formatCallbackData('pkg:held', 1) : 'menu:main',
  )]);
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
    ? rawHtml(translateHtml(language, 'sent_name_with_flat', translations, { name, flat: flatText }))
    : rawHtml(htmlText(language, name));
  return {
    text: translateHtml(language, 'sent_notified_text', translations, { name: nameWithFlat }),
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
  const paragraphs = [bold(translateHtml(language, 'package_notification_text', translations, {
    person_name: personName,
    holder_name: resolvedName,
    holder_flat: resolvedFlat,
  }))];
  if (holderTimes) {
    paragraphs.push(
      `${bold(translate(language, 'sent_times_heading', translations))}\n${htmlText(language, holderTimes)}`,
    );
  }
  if (holderNote) {
    paragraphs.push(
      `${bold(translateHtml(language, 'sent_note_heading', translations, { name: resolvedName }))}\n${htmlText(language, holderNote)}`,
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
    ? `${bold(translate(language, 'mine_header', translations))}\n\n${resolvedPackages
      .map((pkg) => translateHtml(language, 'mine_package_line', translations, {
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
  rows.push([button(language, 'mine_back_button', 'pkg:home')]);
  return { text, reply_markup: keyboard(rows) };
}

export function isMineScreenText(text) {
  if (typeof text !== 'string') return false;
  const plainText = stripHtmlTags(text);
  return Object.values(translations).some((strings) => (
    plainText.startsWith(strings.mine_header)
    || plainText.startsWith(strings.mine_header.replace(/^📬\s*/u, ''))
    || plainText === strings.mine_empty_text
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
      [button(language, 'history_back_button', 'pkg:home')],
    ]),
  };
}

export function historyScreen(language, role, items, { page = 1, hasMore = false } = {}) {
  const held = role === 'held';
  const header = bold(translate(language, held ? 'history_held_header' : 'history_received_header', translations));
  const lineKey = held ? 'history_held_line' : 'history_received_line';
  const emptyKey = held ? 'history_held_empty' : 'history_received_empty';
  const text = items.length > 0
    ? `${header}\n\n${items.map((item) => `• ${translateHtml(language, lineKey, translations, held
      ? { recipient_label: item.recipientLabel, time: item.pickedUpTime }
      : {
        holder_name: holderNameFor(language, item.holderName, item.holderFlat),
        holder_flat: addressLabelFor(language, item.holderFlat),
        time: item.pickedUpTime,
      })}`).join('\n')}`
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

export function heldPackagesScreen(language, items, { page = 1, hasMore = false } = {}) {
  const text = items.length > 0
    ? `${bold(translate(language, 'held_header', translations))}\n\n${items
      .map((item) => `• ${translateHtml(language, 'held_line', translations, {
        recipient_label: item.recipientLabel,
        time: item.receivedTime,
      })}`).join('\n')}`
    : translate(language, 'held_empty', translations);
  const rows = [];
  for (const item of items) {
    rows.push([
      {
        text: translate(language, 'held_edit_button', translations),
        callback_data: formatCallbackData('pkg:edit', item.id),
      },
      {
        text: translate(language, 'held_cancel_button', translations),
        callback_data: formatCallbackData('pkg:cancel', item.id),
      },
    ]);
  }
  if (page > 1) {
    rows.push([button(language, 'history_prev_button', formatCallbackData('pkg:held', page - 1))]);
  }
  if (hasMore) {
    rows.push([button(language, 'history_next_button', formatCallbackData('pkg:held', page + 1))]);
  }
  rows.push([button(language, 'held_back_button', 'pkg:home')]);
  return { text, reply_markup: keyboard(rows) };
}

export function cancelPackageConfirmScreen(language, recipientLabel, packageId) {
  return {
    text: boldFirstLine(translateHtml(language, 'cancel_confirm_text', translations, {
      recipient_label: recipientLabel,
    })),
    reply_markup: keyboard([
      [{
        text: translate(language, 'cancel_confirm_button', translations),
        callback_data: formatCallbackData('pkg:cancelok', packageId),
      }],
      [button(language, 'held_back_button', formatCallbackData('pkg:held', 1))],
    ]),
  };
}

export function holderPackageCancelledScreen(language) {
  return {
    text: translate(language, 'holder_cancelled_text', translations),
    reply_markup: keyboard([
      [button(language, 'held_back_button', formatCallbackData('pkg:held', 1))],
      [button(language, 'fallback_menu_button', 'menu:main')],
    ]),
  };
}

export function recipientUpdatedScreen(language) {
  return {
    text: translate(language, 'recipient_updated_text', translations),
    reply_markup: keyboard([
      [button(language, 'held_back_button', formatCallbackData('pkg:held', 1))],
      [button(language, 'fallback_menu_button', 'menu:main')],
    ]),
  };
}

export function packageMarkedScreen(language, details = null) {
  const text = details
    ? translateHtml(language, 'package_marked_detail_text', translations, {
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

export function packageMarkedToastText(language, details = null) {
  return details
    ? translate(language, 'package_marked_detail_text', translations, {
      person_name: details.personName,
      holder_name: holderNameFor(language, details.holderName, details.holderFlat),
      holder_flat: addressLabelFor(language, details.holderFlat),
    })
    : translate(language, 'package_marked_text', translations);
}

export function accountScreen(language, { paused = false } = {}) {
  const title = bold(translate(language, 'account_text', translations));
  const text = paused
    ? `${title}\n\n${italic(translate(language, 'account_paused_text', translations))}`
    : title;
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
    text: boldFirstLine(translate(language, 'account_delete_confirm_text', translations)),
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
  const text = removableAliases.length > 0
    ? boldFirstLine(translate(language, 'household_remove_text', translations))
    : translate(language, 'household_remove_empty_text', translations);
  return {
    text,
    reply_markup: keyboard([
      ...removableAliases.map((alias) => [{
        text: isolateMixedDirection(language, alias.displayLabel),
        callback_data: formatCallbackData('hh:rm', alias.id),
      }]),
      [button(language, 'household_back_button', 'hh:open')],
    ]),
  };
}
