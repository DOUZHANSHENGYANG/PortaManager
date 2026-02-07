import { FileItem, FileType, AppItem } from './types';

export const MOCK_FILES: FileItem[] = [
    { id: '1', name: 'Work Assets', type: FileType.Folder, dateModified: 'Oct 24, 2023', itemCount: 124 },
    { id: '2', name: 'Design System', type: FileType.Folder, dateModified: 'Nov 02, 2023', itemCount: 48 },
    { id: '3', name: 'Personal Projects', type: FileType.Folder, dateModified: 'Nov 12, 2023', itemCount: 32 },
    { id: '4', name: 'Portable Apps', type: FileType.Folder, dateModified: 'Yesterday', itemCount: 12 },
    { id: '5', name: 'Archive 2023', type: FileType.Folder, dateModified: 'Jan 10, 2024', itemCount: 850 },
    { id: '6', name: 'Notes.txt', type: FileType.Text, size: '2.4 KB', dateModified: 'Oct 15, 2023' },
    { id: '7', name: 'Hero-Banner.png', type: FileType.Image, size: '4.8 MB', dateModified: 'Oct 12, 2023' },
    { id: '8', name: 'Project_Assets.zip', type: FileType.Archive, size: '156 MB', dateModified: 'Sep 28, 2023' },
    { id: '9', name: 'User_Guide.pdf', type: FileType.Pdf, size: '1.2 MB', dateModified: 'Aug 05, 2023' },
];

export const MOCK_APPS: AppItem[] = [
    { id: 'a1', name: 'Photo Editor Pro', version: 'v4.5.2', category: 'Creative Suite', status: 'Ready', iconColor: 'bg-pastel-blue', icon: 'photo_camera' },
    { id: 'a2', name: 'Code Studio', version: 'v1.1.0', category: 'Development', status: 'Update Available', iconColor: 'bg-pastel-lavender', icon: 'code' },
    { id: 'a3', name: 'Web Browser', version: 'v108.0', category: 'Productivity', status: 'Ready', iconColor: 'bg-pastel-peach', icon: 'public' },
    { id: 'a4', name: 'Messenger', version: 'v2.2.0', category: 'Social', status: 'Updating', progress: 64, iconColor: 'bg-pastel-mint', icon: 'chat' },
    { id: 'a5', name: 'Vector Studio', version: 'v3.2.0', category: 'Design Tool', status: 'Ready', iconColor: 'bg-pastel-rose', icon: 'palette' },
    { id: 'a6', name: 'Cloud Explorer', version: 'v0.9.8', category: 'Utilities', status: 'Ready', iconColor: 'bg-pastel-blue', icon: 'cloud' },
];