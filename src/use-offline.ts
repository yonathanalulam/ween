import { useEffect, useState } from "react";
import {
  deviceStorage,
  downloadTasks,
  offlineComics,
  subscribeDownloads,
} from "./offline";
import type { OfflineComic } from "./offline";
export function useOffline() {
  const [records, setRecords] = useState<OfflineComic[]>([]);
  const [tasks, setTasks] = useState(downloadTasks);
  const [storage, setStorage] = useState({
    usage: 0,
    quota: 0,
    persistent: false,
  });
  useEffect(() => {
    let mounted = true;
    const refresh = () => {
      setTasks(downloadTasks());
      void offlineComics()
        .then((result) => {
          if (mounted) setRecords(result);
        })
        .catch(() => {});
      void deviceStorage()
        .then((result) => {
          if (mounted) setStorage(result);
        })
        .catch(() => {});
    };
    refresh();
    const unsubscribe = subscribeDownloads(refresh);
    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);
  return { records, tasks, storage };
}
