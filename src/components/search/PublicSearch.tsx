import React from 'react';
import {SearchExpand} from './Search';

const loadItems=()=>import('../../lib/publicSearchIndex').then(module=>module.publicItems);
export function PublicSearch(){return <SearchExpand label="Search NEXORA" loadItems={loadItems} iconOnly/>}
