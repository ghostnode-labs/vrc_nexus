<?php

/**
 * Table for the coupling of forum accounts with GhostNode accounts (since 1.1.0). Idempotent: used for install and update.
 * The access token is stored encrypted (see wcf\system\vrcnexus\VrcNexusAccount); deleting a forum user deletes the link.
 *
 * @author  GhostNode Labs
 * @license GNU Lesser General Public License <http://opensource.org/licenses/lgpl-license.php>
 */

use wcf\system\database\table\column\NotNullInt10DatabaseTableColumn;
use wcf\system\database\table\column\NotNullVarchar255DatabaseTableColumn;
use wcf\system\database\table\column\TextDatabaseTableColumn;
use wcf\system\database\table\column\TinyintDatabaseTableColumn;
use wcf\system\database\table\column\VarcharDatabaseTableColumn;
use wcf\system\database\table\DatabaseTable;
use wcf\system\database\table\index\DatabaseTableForeignKey;
use wcf\system\database\table\index\DatabaseTableIndex;
use wcf\system\database\table\index\DatabaseTablePrimaryIndex;

return [
    DatabaseTable::create('wcf1_vrcnexus_link')
        ->columns([
            NotNullInt10DatabaseTableColumn::create('userID'),
            NotNullInt10DatabaseTableColumn::create('siteUserID'),
            VarcharDatabaseTableColumn::create('siteName')->length(100)->notNull()->defaultValue(''),
            TextDatabaseTableColumn::create('token')->notNull(),
            TinyintDatabaseTableColumn::create('onlineState')->length(1)->notNull()->defaultValue(-1),
            VarcharDatabaseTableColumn::create('vrchatName')->length(100)->notNull()->defaultValue(''),
            NotNullVarchar255DatabaseTableColumn::create('vrchatURL')->defaultValue(''),
            NotNullVarchar255DatabaseTableColumn::create('profileURL')->defaultValue(''),
            TinyintDatabaseTableColumn::create('isValid')->length(1)->notNull()->defaultValue(1),
            NotNullInt10DatabaseTableColumn::create('linkTime')->defaultValue(0),
            NotNullInt10DatabaseTableColumn::create('checkTime')->defaultValue(0),
        ])
        ->indices([
            DatabaseTablePrimaryIndex::create()->columns(['userID']),
            DatabaseTableIndex::create('siteUserID')->type(DatabaseTableIndex::UNIQUE_TYPE)->columns(['siteUserID']),
            DatabaseTableIndex::create('onlineState')->columns(['isValid', 'onlineState', 'checkTime']),
        ])
        ->foreignKeys([
            DatabaseTableForeignKey::create()
                ->columns(['userID'])
                ->referencedTable('wcf1_user')
                ->referencedColumns(['userID'])
                ->onDelete('CASCADE'),
        ]),
];
