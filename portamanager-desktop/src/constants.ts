import { FileItem, FileType, AppItem } from './types';

export const MOCK_FILES: FileItem[] = [
    { id: '1', name: 'Work Assets', type: FileType.Folder, dateCreated: '2026-01-20 09:21:03', dateModified: '2026-02-06 18:45:28', itemCount: 124 },
    { id: '2', name: 'Design System', type: FileType.Folder, dateCreated: '2026-01-18 11:10:12', dateModified: '2026-02-05 16:22:09', itemCount: 48 },
    { id: '3', name: 'Personal Projects', type: FileType.Folder, dateCreated: '2026-01-10 08:00:00', dateModified: '2026-02-04 22:12:37', itemCount: 32 },
    { id: '4', name: 'Portable Apps', type: FileType.Folder, dateCreated: '2026-01-05 13:33:19', dateModified: '2026-02-07 10:41:58', itemCount: 12 },
    { id: '5', name: 'Archive 2023', type: FileType.Folder, dateCreated: '2025-12-31 19:30:45', dateModified: '2026-01-25 07:15:02', itemCount: 850 },
    { id: '6', name: 'Notes.txt', type: FileType.Text, size: '2.4 KB', dateCreated: '2026-01-28 10:10:10', dateModified: '2026-02-07 09:12:56' },
    { id: '7', name: 'Hero-Banner.png', type: FileType.Image, size: '4.8 MB', dateCreated: '2026-01-15 15:04:31', dateModified: '2026-02-03 18:21:43' },
    { id: '8', name: 'Project_Assets.zip', type: FileType.Archive, size: '156 MB', dateCreated: '2025-12-02 06:32:18', dateModified: '2026-01-11 20:44:27' },
    { id: '9', name: 'User_Guide.pdf', type: FileType.Pdf, size: '1.2 MB', dateCreated: '2026-01-02 08:08:08', dateModified: '2026-02-01 17:05:39' },
];

export const MOCK_APPS: AppItem[] = [
    { id: 'a1', name: 'Photo Editor Pro', version: 'v4.5.2', category: 'Creative Suite', status: 'Ready', iconColor: 'bg-pastel-blue', icon: 'photo_camera' },
    { id: 'a2', name: 'Code Studio', version: 'v1.1.0', category: 'Development', status: 'Update Available', iconColor: 'bg-pastel-lavender', icon: 'code' },
    { id: 'a3', name: 'Web Browser', version: 'v108.0', category: 'Productivity', status: 'Ready', iconColor: 'bg-pastel-peach', icon: 'public' },
    { id: 'a4', name: 'Messenger', version: 'v2.2.0', category: 'Social', status: 'Updating', progress: 64, iconColor: 'bg-pastel-mint', icon: 'chat' },
    { id: 'a5', name: 'Vector Studio', version: 'v3.2.0', category: 'Design Tool', status: 'Ready', iconColor: 'bg-pastel-rose', icon: 'palette' },
    { id: 'a6', name: 'Cloud Explorer', version: 'v0.9.8', category: 'Utilities', status: 'Ready', iconColor: 'bg-pastel-blue', icon: 'cloud' },
];
