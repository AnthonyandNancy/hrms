<?php

declare(strict_types=1);

namespace App\Modules\IAM\Models;

use Illuminate\Database\Eloquent\Model;

final class IamCatalogPublicationGuard extends Model
{
    protected $table = 'iam_catalog_publication_guard';

    public $timestamps = false;
}
