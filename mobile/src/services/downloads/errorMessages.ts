export type DownloadErrorKind =
  | 'verification'
  | 'forbidden'
  | 'expired'
  | 'network'
  | 'storage'
  | 'archive'
  | 'cancelled'
  | 'unknown';

export type DownloadErrorDescription = {
  kind: DownloadErrorKind;
  title: string;
  message: string;
  canRetry: boolean;
  canChooseAnother: boolean;
};

function rawMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error ?? '');
}

const archiveSupport =
  'Yomu supports CBZ/ZIP, CBR/RAR4/RAR5, multipart RAR when all volumes are present, password-protected RAR and 7z archives, EPUB, PDF, image files, and imported image folders.';

export function describeDownloadError(
  error: unknown,
  fallback = 'Yomu could not complete this download.',
): DownloadErrorDescription {
  const raw = rawMessage(error);
  const value = raw.toLowerCase();

  if (/challenge|captcha|verification|cf-mitigated|cf_clearance/.test(value)) {
    return {
      kind: 'verification',
      title: 'Browser verification needed',
      message:
        'This file host requires a browser check before Yomu can download the comic. Complete the check in the verification window, then try this copy again.',
      canRetry: true,
      canChooseAnother: true,
    };
  }

  if (/error 1002|http [45]\d\d/.test(value)) {
    return {
      kind: 'network',
      title: 'The file host returned an error',
      message:
        'Android could not download this file because the host returned an HTTP error. Try another copy or open the issue in your browser.',
      canRetry: true,
      canChooseAnother: true,
    };
  }

  if (/403|forbidden|denied access/.test(value)) {
    return {
      kind: 'forbidden',
      title: 'The file host refused the download',
      message:
        'The host accepted the link in its webpage but rejected Yomu’s file request. Try another copy, or open the issue in your browser first.',
      canRetry: true,
      canChooseAnother: true,
    };
  }

  if (/404|410|expired|no longer available|link is dead/.test(value)) {
    return {
      kind: 'expired',
      title: 'This copy is no longer available',
      message:
        'The file link has expired or was removed by the host. Go back to the issue and choose another copy.',
      canRetry: false,
      canChooseAnother: true,
    };
  }

  if (
    /read now supports cbz|cannot be streamed|page-by-page|must finish downloading/.test(
      value,
    )
  ) {
    return {
      kind: 'archive',
      title: 'Download this comic before reading',
      message:
        'This copy is a CBR/RAR archive. Yomu supports CBR/RAR4/RAR5 after the download finishes, but page-by-page reading is available only for CBZ/ZIP copies. Let the download finish, then open it from your Library.',
      canRetry: true,
      canChooseAnother: true,
    };
  }

  if (/unsupportedrarv5|unsupported.*rar.*v5|rar5/.test(value)) {
    return {
      kind: 'archive',
      title: 'RAR5 archive could not be opened',
      message:
        `This is a RAR5 comic archive. ${archiveSupport} The current Yomu build supports RAR5, so this usually means the file is incomplete or the installed build is outdated. Finish the download, reinstall the latest development build, or choose another copy.`,
      canRetry: true,
      canChooseAnother: true,
    };
  }

  if (/another volume|missing volume|multipart/.test(value)) {
    return {
      kind: 'archive',
      title: 'More archive volumes are needed',
      message:
        `This is a multipart RAR comic and one or more volumes are missing. ${archiveSupport} Import all parts together from the Android document picker, keeping their original filenames.`,
      canRetry: false,
      canChooseAnother: true,
    };
  }

  if (/encrypted|password[- ]protected|password required/.test(value)) {
    return {
      kind: 'archive',
      title: 'This archive is password-protected',
      message:
        `This comic needs its archive password before Yomu can open it. ${archiveSupport} Enter the password from the source or choose another copy.`,
      canRetry: true,
      canChooseAnother: true,
    };
  }

  if (/too many pages|too large|too much|safely/.test(value)) {
    return {
      kind: 'archive',
      title: 'This archive is too large to open safely',
      message:
        `${archiveSupport} This copy exceeds Yomu's safety limits for page count or extracted size. Choose a smaller copy.`,
      canRetry: false,
      canChooseAnother: true,
    };
  }

  if (/unsafe path/.test(value)) {
    return {
      kind: 'archive',
      title: 'This archive has unsafe file paths',
      message:
        `Yomu rejected this archive because one of its paths could write outside the comic cache. ${archiveSupport} Choose another copy.`,
      canRetry: false,
      canChooseAnother: true,
    };
  }

  if (/1006|insufficient|no space|storage/.test(value)) {
    return {
      kind: 'storage',
      title: 'Not enough storage',
      message:
        'Android could not save this comic because the device is low on storage. Free some space and try again.',
      canRetry: true,
      canChooseAnother: false,
    };
  }

  if (/archive|cbz|cbr|zip|rar|html instead|web page|readable/.test(value)) {
    return {
      kind: 'archive',
      title: 'This file is not a readable comic archive',
      message:
        `The host returned an incomplete file, a webpage, or a corrupt archive. ${archiveSupport} Choose another copy or download it in your browser and import it into Yomu.`,
      canRetry: false,
      canChooseAnother: true,
    };
  }

  if (
    /cancel|1008|network|timeout|timed out|connection|failed to fetch|could not reach/.test(
      value,
    )
  ) {
    return {
      kind: value.includes('cancel') ? 'cancelled' : 'network',
      title: value.includes('cancel') ? 'Download cancelled' : 'Connection problem',
      message: value.includes('cancel')
        ? 'The download was cancelled before it finished.'
        : 'The file host could not be reached. Check your connection and try again.',
      canRetry: !value.includes('cancel'),
      canChooseAnother: false,
    };
  }

  return {
    kind: 'unknown',
    title: 'Download could not finish',
    message: raw || fallback,
    canRetry: true,
    canChooseAnother: true,
  };
}

export function downloadErrorText(error: unknown, fallback?: string) {
  return describeDownloadError(error, fallback).message;
}
