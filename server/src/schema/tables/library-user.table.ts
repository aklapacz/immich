import { ForeignKeyColumn, Index, Table } from '@immich/sql-tools';
import { LibraryTable } from 'src/schema/tables/library.table.js';
import { UserTable } from 'src/schema/tables/user.table.js';

@Table('library_user')
@Index({ name: 'library_user_userId_idx', columns: ['userId', 'libraryId'] })
export class LibraryUserTable {
  @ForeignKeyColumn(() => LibraryTable, { primary: true, nullable: false, onDelete: 'CASCADE', onUpdate: 'CASCADE' })
  libraryId!: string;

  @ForeignKeyColumn(() => UserTable, { primary: true, nullable: false, onDelete: 'CASCADE', onUpdate: 'CASCADE' })
  userId!: string;
}
